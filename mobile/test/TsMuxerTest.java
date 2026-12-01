import africa.doanyon.churchlive.TsMuxer;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/* Lit un flux H.264 Annex-B (avec AUD) et un flux AAC ADTS créés par ffmpeg, les multiplexe avec TsMuxer, écrit out.ts.
   Usage : java -cp . TsMuxerTest.java video.h264 audio.aac out.ts fps */
public class TsMuxerTest {
    public static void main(String[] a) throws Exception {
        byte[] v = Files.readAllBytes(Paths.get(a[0])), au = Files.readAllBytes(Paths.get(a[1]));
        int fps = Integer.parseInt(a[3]);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        TsMuxer m = new TsMuxer((b, o, l) -> out.write(b, o, l), true);
        List<int[]> starts = new ArrayList<>();
        for (int i = 0; i + 5 < v.length; i++) if (v[i] == 0 && v[i + 1] == 0 && v[i + 2] == 0 && v[i + 3] == 1 && (v[i + 4] & 0x1F) == 9) starts.add(new int[]{i});
        int frames = 0, key = 0;
        long vEnd = 0;
        int ap = 0;
        long aPts = 0;
        for (int k = 0; k < starts.size(); k++) {
            int s = starts.get(k)[0] + 6, e = k + 1 < starts.size() ? starts.get(k + 1)[0] : v.length;
            boolean isKey = false;
            for (int i = s; i + 4 < e; i++) if (v[i] == 0 && v[i + 1] == 0 && v[i + 2] == 1 && (v[i + 3] & 0x1F) == 5) { isKey = true; break; }
            long pts = (long) k * 1000000L / fps;
            while (ap + 7 < au.length && aPts <= pts) {
                int len = ((au[ap + 3] & 3) << 11) | ((au[ap + 4] & 0xFF) << 3) | ((au[ap + 5] & 0xE0) >> 5);
                m.writeAudio(au, ap, len, aPts);
                ap += len;
                aPts += 1024L * 1000000L / 44100;
            }
            m.writeVideo(v, s, e - s, pts, isKey);
            frames++;
            if (isKey) key++;
        }
        Files.write(Paths.get(a[2]), out.toByteArray());
        System.out.println("frames=" + frames + " keys=" + key + " bytes=" + out.size());
    }
}
