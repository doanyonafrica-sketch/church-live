package africa.doanyon.churchlive;

import android.content.Context;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaRecorder;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Range;
import android.util.Size;
import android.view.Surface;
import android.view.WindowManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/* « Direct natif » : la caméra et le micro du téléphone sont lus par Android lui-même (Camera2 + AudioRecord), encodés par la puce vidéo
   (MediaCodec H.264 + AAC) et envoyés tels quels au PC dans un flux MPEG-TS (voir TsMuxer), sans navigateur, sans WebView, sans WebRTC.
   Le PC recopie le flux vers OBS (Source média). Si le réseau ralentit, les images non clés sont abandonnées jusqu'à la prochaine image clé
   (le retard reste borné à environ une seconde) ; si la liaison tombe, elle est rétablie seule. Si la caméra s'interrompt, elle est rouverte seule.
   Chaque appel est protégé : une erreur est notée dans status() et ne ferme jamais l'application. */
public class NativeStreamer {
    private static final int RATE = 44100;
    private final Context ctx;
    private final String base, room, code, id;
    private final int height, fps, kbps;
    private final boolean front;

    private volatile boolean running, online, needKey = true, muted;
    private volatile String err = "", vErr = "";
    private volatile int outW, outH, rot;
    private final LinkedBlockingQueue<byte[]> q = new LinkedBlockingQueue<byte[]>();
    private final AtomicLong pending = new AtomicLong(), sent = new AtomicLong();
    private final AtomicInteger frames = new AtomicInteger();
    private final Object mux = new Object();
    private TsMuxer muxer;
    private long baseUs;
    private long lastSync;
    private long stT, stBytes;
    private int stFrames, stFps;
    private double stMbps;

    private HandlerThread camThread;
    private Handler cam;
    private CameraDevice dev;
    private CameraCaptureSession session;
    private volatile MediaCodec enc;
    private Surface encSurface;
    private AudioRecord rec;
    private MediaCodec aenc;
    private volatile Socket sock;
    private Thread senderT, audioT;

    public NativeStreamer(Context ctx, String base, String room, String code, String id, int height, int fps, int kbps, boolean front) {
        this.ctx = ctx;
        this.base = base;
        this.room = room;
        this.code = code == null ? "" : code;
        this.id = id == null ? "" : id;
        this.height = height;
        this.fps = fps;
        this.kbps = Math.max(300, kbps);
        this.front = front;
    }

    private static long nowUs() {
        return System.nanoTime() / 1000;
    }

    /* Démarre l'envoi. Renvoie "ok" ou la raison de l'échec. La caméra, elle, se rouvre seule en cas d'incident. */
    public synchronized String start() {
        if (running) return "ok";
        try {
            running = true;
            baseUs = nowUs();
            boolean audio = initAudio();
            muxer = new TsMuxer(new TsMuxer.Sink() {
                @Override
                public void write(byte[] b, int off, int len) {
                    byte[] c = Arrays.copyOfRange(b, off, off + len);
                    pending.addAndGet(len);
                    q.offer(c);
                }
            }, audio);
            senderT = new Thread(new Runnable() {
                @Override
                public void run() {
                    senderLoop();
                }
            }, "tpr-send");
            senderT.start();
            if (audio) {
                audioT = new Thread(new Runnable() {
                    @Override
                    public void run() {
                        audioLoop();
                    }
                }, "tpr-audio");
                audioT.start();
            }
            camThread = new HandlerThread("tpr-cam");
            camThread.start();
            cam = new Handler(camThread.getLooper());
            cam.post(new Runnable() {
                @Override
                public void run() {
                    openVideo();
                }
            });
            return "ok";
        } catch (Throwable t) {
            stop();
            return "erreur : " + t.getClass().getSimpleName() + (t.getMessage() != null ? " " + t.getMessage() : "");
        }
    }

    public synchronized void stop() {
        running = false;
        online = false;
        try {
            Socket s = sock;
            if (s != null) s.close();
        } catch (Throwable ignored) {
        }
        try {
            if (cam != null) cam.removeCallbacksAndMessages(null);
        } catch (Throwable ignored) {
        }
        closeVideo();
        try {
            if (camThread != null) camThread.quitSafely();
        } catch (Throwable ignored) {
        }
        try {
            if (senderT != null) senderT.interrupt();
            if (audioT != null) audioT.interrupt();
        } catch (Throwable ignored) {
        }
        try {
            if (rec != null) {
                rec.stop();
                rec.release();
            }
        } catch (Throwable ignored) {
        }
        try {
            if (aenc != null) {
                aenc.stop();
                aenc.release();
            }
        } catch (Throwable ignored) {
        }
        rec = null;
        aenc = null;
        q.clear();
        pending.set(0);
    }

    public void setMuted(boolean m) {
        muted = m;
    }

    /* État pour la page et le PC : image/s et débit réellement envoyés (calculés depuis le précédent appel) */
    public synchronized String status() {
        long now = System.currentTimeMillis();
        if (now - stT >= 1000) {
            if (stT > 0) {
                double s = (now - stT) / 1000.0;
                stFps = (int) Math.round((frames.get() - stFrames) / s);
                stMbps = Math.round((sent.get() - stBytes) * 8 / s / 1e5) / 10.0;
            }
            stT = now;
            stFrames = frames.get();
            stBytes = sent.get();
        }
        return "{\"on\":" + running + ",\"online\":" + online + ",\"fps\":" + stFps + ",\"mbps\":" + stMbps + ",\"w\":" + outW + ",\"h\":" + outH
                + ",\"rot\":" + rot + ",\"queue\":" + (pending.get() / 1024) + ",\"err\":\"" + (vErr.length() > 0 ? vErr : err).replace("\"", "'") + "\"}";
    }

    /* ───────────── Envoi au PC (requête HTTP sans fin, découpée en « chunks ») ───────────── */
    private void senderLoop() {
        int wait = 1000;
        while (running) {
            Socket s = null;
            try {
                URL u = new URL(base);
                String host = u.getHost();
                int port = u.getPort() > 0 ? u.getPort() : 80;
                s = new Socket();
                s.setTcpNoDelay(true);
                s.connect(new InetSocketAddress(host, port), 4000);
                sock = s;
                OutputStream o = s.getOutputStream();
                String head = "POST /native/ingest/" + room + "?w=" + outW + "&h=" + outH + "&fps=" + fps + "&rot=" + rot
                        + " HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nTransfer-Encoding: chunked\r\nContent-Type: video/mp2t\r\nX-TPR-Code: "
                        + code + "\r\nX-TPR-Id: " + id + "\r\nConnection: close\r\n\r\n";
                o.write(head.getBytes("US-ASCII"));
                o.flush();
                int status = readStatus(s);
                if (status == 403) {
                    err = "code d'appairage refusé par le PC";
                    throw new IOException("403");
                }
                if (status == 409) {
                    err = "cette caméra est déjà utilisée par un autre téléphone";
                    throw new IOException("409");
                }
                if (status != 200) {
                    err = "réponse inattendue du PC (" + status + ")";
                    throw new IOException("http");
                }
                err = "";
                wait = 1000;
                q.clear();
                pending.set(0);
                needKey = true;
                online = true;
                requestSync();
                ByteArrayOutputStream body = new ByteArrayOutputStream(65536);
                while (running) {
                    byte[] c = q.poll(1000, TimeUnit.MILLISECONDS);
                    if (c == null) continue;
                    body.reset();
                    body.write(c, 0, c.length);
                    while (body.size() < 131072) {
                        byte[] n = q.poll();
                        if (n == null) break;
                        body.write(n, 0, n.length);
                    }
                    int len = body.size();
                    o.write((Integer.toHexString(len) + "\r\n").getBytes("US-ASCII"));
                    body.writeTo(o);
                    o.write(13);
                    o.write(10);
                    o.flush();
                    sent.addAndGet(len);
                    pending.addAndGet(-len);
                }
            } catch (InterruptedException ie) {
                break;
            } catch (Throwable t) {
                if (running && err.length() == 0) err = "PC injoignable";
            } finally {
                online = false;
                sock = null;
                try {
                    if (s != null) s.close();
                } catch (Throwable ignored) {
                }
                q.clear();
                pending.set(0);
            }
            try {
                Thread.sleep(wait);
            } catch (InterruptedException ie) {
                break;
            }
            wait = Math.min(wait * 2, 4000);
        }
    }

    /* Lit « HTTP/1.1 200 OK » ; si le PC ne répond pas dans les 1,5 s, on continue comme si tout allait bien (200). */
    private int readStatus(Socket s) {
        try {
            s.setSoTimeout(1500);
            InputStream in = s.getInputStream();
            StringBuilder sb = new StringBuilder();
            int c;
            while (sb.length() < 64 && (c = in.read()) != -1 && c != '\n') sb.append((char) c);
            s.setSoTimeout(0);
            String[] p = sb.toString().trim().split(" ");
            return p.length > 1 ? Integer.parseInt(p[1]) : 0;
        } catch (SocketTimeoutException e) {
            try {
                s.setSoTimeout(0);
            } catch (Throwable ignored) {
            }
            return 200;
        } catch (Throwable t) {
            return 0;
        }
    }

    private void requestSync() {
        long now = System.currentTimeMillis();
        if (now - lastSync < 400) return;
        lastSync = now;
        try {
            MediaCodec e = enc;
            if (e != null && Build_SDK_OK()) {
                Bundle b = new Bundle();
                b.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
                e.setParameters(b);
            }
        } catch (Throwable ignored) {
        }
    }

    private static boolean Build_SDK_OK() {
        return android.os.Build.VERSION.SDK_INT >= 19;
    }

    /* ───────────── Image : Camera2 → encodeur H.264 (surface) ───────────── */
    private void openVideo() {
        if (!running) return;
        try {
            CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
            String[] ids = cm.getCameraIdList();
            if (ids.length == 0) throw new IllegalStateException("aucune caméra");
            String camId = null;
            CameraCharacteristics cc = null;
            for (String s : ids) {
                CameraCharacteristics c = cm.getCameraCharacteristics(s);
                Integer f = c.get(CameraCharacteristics.LENS_FACING);
                if (f != null && f == (front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK)) {
                    camId = s;
                    cc = c;
                    break;
                }
            }
            if (camId == null) {
                camId = ids[0];
                cc = cm.getCameraCharacteristics(camId);
            }
            final CameraCharacteristics chars = cc;
            StreamConfigurationMap map = cc.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size pick = chooseSize(map == null ? null : map.getOutputSizes(MediaCodec.class));
            outW = pick.getWidth();
            outH = pick.getHeight();
            Integer so = cc.get(CameraCharacteristics.SENSOR_ORIENTATION);
            int sensor = so == null ? 90 : so;
            int disp = 0;
            try {
                disp = ((WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRotation() * 90;
            } catch (Throwable ignored) {
            }
            Integer lf = cc.get(CameraCharacteristics.LENS_FACING);
            boolean isFront = lf != null && lf == CameraCharacteristics.LENS_FACING_FRONT;
            rot = isFront ? (sensor + disp) % 360 : (sensor - disp + 360) % 360;   /* 0 = image droite ; 180 = à l'envers (retourner le téléphone) */
            startEncoder(pick);
            cm.openCamera(camId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(CameraDevice d) {
                    dev = d;
                    startSession(chars);
                }

                @Override
                public void onDisconnected(CameraDevice d) {
                    try {
                        d.close();
                    } catch (Throwable ignored) {
                    }
                    videoFail("caméra déconnectée (prise par une autre application ?)");
                }

                @Override
                public void onError(CameraDevice d, int e) {
                    try {
                        d.close();
                    } catch (Throwable ignored) {
                    }
                    videoFail("erreur caméra " + e);
                }
            }, cam);
        } catch (Throwable t) {
            videoFail("caméra : " + t.getClass().getSimpleName() + (t.getMessage() != null ? " " + t.getMessage() : ""));
        }
    }

    private Size chooseSize(Size[] sizes) {
        if (sizes == null || sizes.length == 0) return new Size(height * 16 / 9, height);
        Size best = null;
        for (Size s : sizes) {
            boolean wide = Math.abs(s.getWidth() * 9 - s.getHeight() * 16) <= 16;
            if (wide && s.getHeight() <= height && (best == null || s.getHeight() > best.getHeight())) best = s;
        }
        if (best != null) return best;
        for (Size s : sizes) {
            if (s.getHeight() <= height && (best == null || s.getWidth() * s.getHeight() > best.getWidth() * best.getHeight())) best = s;
        }
        if (best != null) return best;
        best = sizes[0];
        for (Size s : sizes) if (s.getWidth() * s.getHeight() < best.getWidth() * best.getHeight()) best = s;
        return best;
    }

    private MediaFormat videoFormat(Size sz, boolean cbr) {
        MediaFormat f = MediaFormat.createVideoFormat("video/avc", sz.getWidth(), sz.getHeight());
        f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        f.setInteger(MediaFormat.KEY_BIT_RATE, kbps * 1000);
        f.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
        f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);   /* une image clé par seconde : OBS démarre en moins d'une seconde */
        if (cbr) f.setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR);
        return f;
    }

    private void startEncoder(Size sz) throws IOException {
        MediaCodec e = MediaCodec.createEncoderByType("video/avc");
        try {
            e.configure(videoFormat(sz, true), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        } catch (Throwable t) {   /* débit constant refusé par cette puce : on réessaie sans */
            try {
                e.release();
            } catch (Throwable ignored) {
            }
            e = MediaCodec.createEncoderByType("video/avc");
            e.configure(videoFormat(sz, false), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        }
        encSurface = e.createInputSurface();
        e.start();
        enc = e;
        final MediaCodec fe = e;
        new Thread(new Runnable() {
            @Override
            public void run() {
                drainVideo(fe);
            }
        }, "tpr-venc").start();
    }

    private void startSession(CameraCharacteristics cc) {
        try {
            CameraDevice d = dev;
            if (d == null || encSurface == null) return;
            final CameraCharacteristics chars = cc;
            d.createCaptureSession(Collections.singletonList(encSurface), new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(CameraCaptureSession s) {
                    session = s;
                    try {
                        CameraDevice dd = dev;
                        if (dd == null) return;
                        CaptureRequest.Builder b = dd.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                        b.addTarget(encSurface);
                        int[] af = chars.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
                        if (af != null) {
                            for (int m : af) {
                                if (m == CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO) {
                                    b.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO);
                                    break;
                                }
                            }
                        }
                        Range<Integer> r = pickRange(chars);
                        if (r != null) b.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, r);
                        s.setRepeatingRequest(b.build(), null, cam);
                        vErr = "";
                    } catch (Throwable t) {
                        videoFail("session caméra : " + t.getClass().getSimpleName());
                    }
                }

                @Override
                public void onConfigureFailed(CameraCaptureSession s) {
                    videoFail("la caméra refuse cette définition");
                }
            }, cam);
        } catch (Throwable t) {
            videoFail("session caméra : " + t.getClass().getSimpleName());
        }
    }

    private Range<Integer> pickRange(CameraCharacteristics cc) {
        Range<Integer>[] rs = cc.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
        if (rs == null) return null;
        Range<Integer> best = null;
        for (Range<Integer> r : rs) {
            if (r.getUpper() == fps && (best == null || r.getLower() > best.getLower())) best = r;
        }
        if (best != null) return best;
        for (Range<Integer> r : rs) {
            if (r.getUpper() <= fps && (best == null || r.getUpper() > best.getUpper() || (r.getUpper() == best.getUpper() && r.getLower() > best.getLower()))) best = r;
        }
        return best;
    }

    /* Caméra interrompue : tout est refermé puis rouvert dans 2,5 s (appel téléphonique, autre application…). Le son et l'envoi continuent. */
    private void videoFail(String why) {
        vErr = why;
        closeVideo();
        if (running && cam != null) {
            cam.postDelayed(new Runnable() {
                @Override
                public void run() {
                    openVideo();
                }
            }, 2500);
        }
    }

    private void closeVideo() {
        MediaCodec e = enc;
        enc = null;   /* arrête la boucle de lecture de l'encodeur */
        try {
            if (session != null) session.close();
        } catch (Throwable ignored) {
        }
        session = null;
        try {
            if (dev != null) dev.close();
        } catch (Throwable ignored) {
        }
        dev = null;
        try {
            if (e != null) e.stop();
        } catch (Throwable ignored) {
        }
        try {
            if (e != null) e.release();
        } catch (Throwable ignored) {
        }
        try {
            if (encSurface != null) encSurface.release();
        } catch (Throwable ignored) {
        }
        encSurface = null;
    }

    private void drainVideo(MediaCodec e) {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        byte[] cfg = null;
        while (running && e == enc) {
            int i;
            try {
                i = e.dequeueOutputBuffer(info, 20000);
            } catch (Throwable t) {
                break;
            }
            if (i < 0) continue;
            try {
                ByteBuffer bb = e.getOutputBuffer(i);
                if (bb != null && info.size > 0) {
                    bb.position(info.offset);
                    bb.limit(info.offset + info.size);
                    byte[] d = new byte[info.size];
                    bb.get(d);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) cfg = d;
                    else onVideo(d, (info.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0, cfg);
                }
            } catch (Throwable ignored) {
            } finally {
                try {
                    e.releaseOutputBuffer(i, false);
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private void onVideo(byte[] d, boolean key, byte[] cfg) {
        if (!online) {
            needKey = true;
            return;
        }
        long maxPending = Math.max(200000L, kbps * 125L);   /* environ une seconde de données en attente d'envoi */
        if (pending.get() > maxPending) {   /* réseau trop lent : on abandonne jusqu'à la prochaine image clé, le retard reste borné */
            needKey = true;
            requestSync();
            return;
        }
        if (needKey && !key) {
            requestSync();
            return;
        }
        byte[] au = d;
        if (key) {
            needKey = false;
            if (cfg != null && !(d.length > 4 && (d[4] & 0x1F) == 7)) {   /* SPS/PPS devant chaque image clé */
                au = new byte[cfg.length + d.length];
                System.arraycopy(cfg, 0, au, 0, cfg.length);
                System.arraycopy(d, 0, au, cfg.length, d.length);
            }
        }
        try {
            synchronized (mux) {
                muxer.writeVideo(au, 0, au.length, nowUs() - baseUs, key);
            }
            frames.incrementAndGet();
        } catch (Throwable ignored) {
        }
    }

    /* ───────────── Son : micro → AAC ───────────── */
    private boolean initAudio() {
        try {
            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0) return false;
            AudioRecord r = new AudioRecord(MediaRecorder.AudioSource.MIC, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min * 2, 8192));
            if (r.getState() != AudioRecord.STATE_INITIALIZED) {
                r.release();
                return false;
            }
            MediaFormat f = MediaFormat.createAudioFormat("audio/mp4a-latm", RATE, 1);
            f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            f.setInteger(MediaFormat.KEY_BIT_RATE, 96000);
            f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 8192);
            MediaCodec a = MediaCodec.createEncoderByType("audio/mp4a-latm");
            a.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            a.start();
            r.startRecording();
            rec = r;
            aenc = a;
            return true;
        } catch (Throwable t) {   /* pas de micro : le direct part quand même, en image seule */
            return false;
        }
    }

    private void audioLoop() {
        AudioRecord r = rec;
        MediaCodec a = aenc;
        if (r == null || a == null) return;
        byte[] pcm = new byte[2048];
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        long samples = 0, t0 = -1;
        while (running) {
            try {
                int n = r.read(pcm, 0, pcm.length);
                if (n < 0) break;
                if (n == 0) continue;
                if (t0 < 0) t0 = nowUs() - (n / 2) * 1000000L / RATE;
                if (muted) Arrays.fill(pcm, 0, n, (byte) 0);
                int ii = a.dequeueInputBuffer(10000);
                if (ii >= 0) {
                    ByteBuffer ib = a.getInputBuffer(ii);
                    ib.clear();
                    ib.put(pcm, 0, n);
                    a.queueInputBuffer(ii, 0, n, t0 + samples * 1000000L / RATE, 0);
                    samples += n / 2;
                }
                int oi;
                while ((oi = a.dequeueOutputBuffer(info, 0)) >= 0) {
                    if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && info.size > 0 && online) {
                        ByteBuffer ob = a.getOutputBuffer(oi);
                        ob.position(info.offset);
                        ob.limit(info.offset + info.size);
                        byte[] fr = new byte[info.size + 7];
                        TsMuxer.adtsHeader(fr, info.size, RATE);
                        ob.get(fr, 7, info.size);
                        synchronized (mux) {
                            muxer.writeAudio(fr, 0, fr.length, info.presentationTimeUs - baseUs);
                        }
                    }
                    a.releaseOutputBuffer(oi, false);
                }
            } catch (Throwable t) {
                if (!running) break;
            }
        }
    }
}
