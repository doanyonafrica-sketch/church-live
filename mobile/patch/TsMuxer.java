package africa.doanyon.churchlive;

import java.io.IOException;

/* Mini multiplexeur MPEG-TS (H.264 + AAC ADTS), sans aucune dépendance Android.
   Il met l'image et le son du téléphone dans un flux que OBS (Source média) lit tel quel, sans navigateur et sans WebRTC.
   Chaque image clé est précédée des tables PAT/PMT : un lecteur qui arrive en cours de route démarre à l'image clé suivante. */
public class TsMuxer {
    public interface Sink {
        void write(byte[] b, int off, int len) throws IOException;
    }

    private static final int PID_PMT = 0x1000, PID_VIDEO = 0x100, PID_AUDIO = 0x101;
    private static final long OFFSET = 90000;   /* 1 s d'avance : jamais d'horodatage négatif */
    private final Sink sink;
    private final int[] cc = new int[3];        /* compteurs de continuité : PAT/PMT, vidéo, audio */
    private final byte[] pkt = new byte[188];
    private final boolean audio;
    private long lastTables = Long.MIN_VALUE;

    public TsMuxer(Sink sink, boolean withAudio) {
        this.sink = sink;
        this.audio = withAudio;
    }

    /* Image vidéo complète au format Annex-B (SPS/PPS inclus sur les images clés). ptsUs en microsecondes. */
    public void writeVideo(byte[] au, int off, int len, long ptsUs, boolean key) throws IOException {
        long pts = ptsUs * 9 / 100 + OFFSET;
        if (key || pts - lastTables > 45000) writeTables(pts);
        byte[] aud = {0, 0, 0, 1, 0x09, (byte) 0xF0};
        int total = 14 + aud.length + len;
        byte[] pes = new byte[total];
        pesHeader(pes, 0xE0, 0, pts);
        System.arraycopy(aud, 0, pes, 14, aud.length);
        System.arraycopy(au, off, pes, 14 + aud.length, len);
        writePes(PID_VIDEO, 1, pes, total, true, pts - 3000);
    }

    /* Une trame AAC avec son en-tête ADTS. */
    public void writeAudio(byte[] adts, int off, int len, long ptsUs) throws IOException {
        if (!audio) return;
        long pts = ptsUs * 9 / 100 + OFFSET;
        int total = 14 + len;
        byte[] pes = new byte[total];
        pesHeader(pes, 0xC0, total - 6, pts);
        System.arraycopy(adts, off, pes, 14, len);
        writePes(PID_AUDIO, 2, pes, total, false, 0);
    }

    /* En-tête ADTS de 7 octets pour une trame AAC-LC mono de frameLen octets. */
    public static void adtsHeader(byte[] h, int frameLen, int sampleRate) {
        int sf;
        switch (sampleRate) {
            case 48000: sf = 3; break;
            case 32000: sf = 5; break;
            case 24000: sf = 6; break;
            case 22050: sf = 7; break;
            case 16000: sf = 8; break;
            default: sf = 4;   /* 44100 */
        }
        int len = frameLen + 7;
        h[0] = (byte) 0xFF;
        h[1] = (byte) 0xF1;
        h[2] = (byte) ((1 << 6) | (sf << 2));
        h[3] = (byte) (((1 & 3) << 6) | (len >> 11));
        h[4] = (byte) ((len >> 3) & 0xFF);
        h[5] = (byte) (((len & 7) << 5) | 0x1F);
        h[6] = (byte) 0xFC;
    }

    private void pesHeader(byte[] b, int sid, int pesLen, long pts) {
        b[0] = 0; b[1] = 0; b[2] = 1; b[3] = (byte) sid;
        b[4] = (byte) (pesLen >> 8); b[5] = (byte) pesLen;
        b[6] = (byte) 0x80; b[7] = (byte) 0x80; b[8] = 5;
        b[9] = (byte) (0x21 | (((pts >> 30) & 7) << 1));
        b[10] = (byte) (pts >> 22);
        b[11] = (byte) ((((pts >> 15) & 0x7F) << 1) | 1);
        b[12] = (byte) (pts >> 7);
        b[13] = (byte) (((pts & 0x7F) << 1) | 1);
    }

    private void writeTables(long pts) throws IOException {
        lastTables = pts;
        byte[] pat = {0x00, (byte) 0xB0, 0x0D, 0x00, 0x01, (byte) 0xC1, 0x00, 0x00, 0x00, 0x01, (byte) (0xE0 | (PID_PMT >> 8)), (byte) PID_PMT, 0, 0, 0, 0};
        crc(pat, 0, 12);
        writeSection(0, pat, 16);
        int n = audio ? 2 : 1;
        int secLen = 9 + 5 * n + 4;
        byte[] pmt = new byte[3 + secLen];
        pmt[0] = 0x02; pmt[1] = (byte) (0xB0 | (secLen >> 8)); pmt[2] = (byte) secLen;
        pmt[3] = 0x00; pmt[4] = 0x01; pmt[5] = (byte) 0xC1; pmt[6] = 0; pmt[7] = 0;
        pmt[8] = (byte) (0xE0 | (PID_VIDEO >> 8)); pmt[9] = (byte) PID_VIDEO;   /* PCR sur la vidéo */
        pmt[10] = (byte) 0xF0; pmt[11] = 0;
        int p = 12;
        pmt[p++] = 0x1B; pmt[p++] = (byte) (0xE0 | (PID_VIDEO >> 8)); pmt[p++] = (byte) PID_VIDEO; pmt[p++] = (byte) 0xF0; pmt[p++] = 0;
        if (audio) { pmt[p++] = 0x0F; pmt[p++] = (byte) (0xE0 | (PID_AUDIO >> 8)); pmt[p++] = (byte) PID_AUDIO; pmt[p++] = (byte) 0xF0; pmt[p++] = 0; }
        crc(pmt, 0, p);
        writeSection(PID_PMT, pmt, p + 4);
    }

    private static void crc(byte[] b, int from, int to) {
        int c = 0xFFFFFFFF;
        for (int i = from; i < to; i++) {
            c ^= (b[i] & 0xFF) << 24;
            for (int k = 0; k < 8; k++) c = (c & 0x80000000) != 0 ? (c << 1) ^ 0x04C11DB7 : c << 1;
        }
        b[to] = (byte) (c >> 24); b[to + 1] = (byte) (c >> 16); b[to + 2] = (byte) (c >> 8); b[to + 3] = (byte) c;
    }

    private void writeSection(int pid, byte[] sec, int len) throws IOException {
        for (int i = 0; i < 188; i++) pkt[i] = (byte) 0xFF;
        pkt[0] = 0x47; pkt[1] = (byte) (0x40 | (pid >> 8)); pkt[2] = (byte) pid;
        pkt[3] = (byte) (0x10 | (cc[0]++ & 15));
        pkt[4] = 0;   /* pointer_field */
        System.arraycopy(sec, 0, pkt, 5, len);
        sink.write(pkt, 0, 188);
    }

    private void writePes(int pid, int ccIdx, byte[] d, int len, boolean withPcr, long pcr) throws IOException {
        int pos = 0;
        boolean first = true;
        while (pos < len) {
            boolean pc = first && withPcr;
            int cap = 184 - (pc ? 8 : 0);
            int rem = len - pos;
            pkt[0] = 0x47; pkt[1] = (byte) ((first ? 0x40 : 0) | (pid >> 8)); pkt[2] = (byte) pid;
            int c = cc[ccIdx]++ & 15, at;
            if (rem >= cap) {
                if (pc) {
                    pkt[3] = (byte) (0x30 | c); pkt[4] = 7; pkt[5] = 0x10; putPcr(pcr); at = 12;
                } else {
                    pkt[3] = (byte) (0x10 | c); at = 4;
                }
                System.arraycopy(d, pos, pkt, at, cap);
                pos += cap;
            } else {
                int af = 184 - rem;   /* octets d'adaptation, y compris l'octet de longueur */
                pkt[3] = (byte) (0x30 | c);
                pkt[4] = (byte) (af - 1);
                if (af >= 2) {
                    pkt[5] = (byte) (pc ? 0x10 : 0);
                    int fill = 6;
                    if (pc) { putPcr(pcr); fill = 12; }
                    for (int i = fill; i < 4 + af; i++) pkt[i] = (byte) 0xFF;
                }
                System.arraycopy(d, pos, pkt, 4 + af, rem);
                pos += rem;
            }
            sink.write(pkt, 0, 188);
            first = false;
        }
    }

    private void putPcr(long base) {
        pkt[6] = (byte) (base >> 25); pkt[7] = (byte) (base >> 17); pkt[8] = (byte) (base >> 9); pkt[9] = (byte) (base >> 1);
        pkt[10] = (byte) (((base & 1) << 7) | 0x7E); pkt[11] = 0;
    }
}
