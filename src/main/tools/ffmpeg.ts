import { spawn } from "child_process";

export interface ReelOptions {
  input: string;
  output: string;
  /** Początek fragmentu w sekundach. */
  start: number;
  /** Długość fragmentu w sekundach. */
  duration: number;
  /** "crop" = wycina środek kadru do 9:16; "fit" = cały kadr na rozmytym tle. */
  mode: "crop" | "fit";
  /** Plik .srt z napisami do wypalenia (opcjonalnie). */
  subtitlesFile?: string;
  /** Plik z muzyką (opcjonalnie). */
  musicFile?: string;
  /** Głośność muzyki 0..1 (dźwięk z gry zostaje na 1). */
  musicVolume?: number;
}

/** Zamienia ścieżkę na postać bezpieczną w filtrze ffmpeg (Windows: C\:/folder/plik.srt). */
export function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/** Buduje argumenty ffmpeg dla pionowej rolki 1080x1920. */
export function buildReelArgs(o: ReelOptions): string[] {
  const args = ["-y", "-ss", String(o.start), "-t", String(o.duration), "-i", o.input];
  if (o.musicFile) args.push("-stream_loop", "-1", "-i", o.musicFile);

  let video: string;
  if (o.mode === "crop") {
    video = "[0:v]scale=-2:1920,crop=1080:1920[v0]";
  } else {
    video =
      "[0:v]split=2[bg][fg];" +
      "[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:2[bgb];" +
      "[fg]scale=1080:-2[fgs];" +
      "[bgb][fgs]overlay=(W-w)/2:(H-h)/2[v0]";
  }
  if (o.subtitlesFile) {
    video +=
      `;[v0]subtitles='${escapeFilterPath(o.subtitlesFile)}':` +
      "force_style='Alignment=2,FontSize=14,Bold=1,Outline=2,MarginV=60'[v]";
  } else {
    video += ";[v0]null[v]";
  }

  let filter = video;
  const maps = ["-map", "[v]"];
  if (o.musicFile) {
    const vol = Math.max(0, Math.min(1, o.musicVolume ?? 0.3));
    filter += `;[1:a]volume=${vol}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]`;
    maps.push("-map", "[a]");
  } else {
    maps.push("-map", "0:a?");
  }

  return [
    ...args,
    "-filter_complex",
    filter,
    ...maps,
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-r",
    "30",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-shortest",
    "-movflags",
    "+faststart",
    o.output,
  ];
}

export function runFfmpeg(ffmpegPath: string, args: string[], timeoutMs = 15 * 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath || "ffmpeg", args, { windowsHide: true });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error("ffmpeg działał za długo i został zatrzymany."));
    }, timeoutMs);
    proc.stderr.on("data", (d) => {
      stderr = (stderr + d.toString()).slice(-4000);
    });
    proc.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Nie udało się uruchomić ffmpeg (${e.message}). Sprawdź ścieżkę w Ustawieniach.`));
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg zakończył się błędem ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}
