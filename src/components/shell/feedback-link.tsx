"use client";

import { Mic, RotateCcw, Send, Square, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { childIdFromPath, formatDuration, MAX_FEEDBACK_SECONDS } from "@/lib/feedback";
import { uploadFile } from "@/lib/file-upload";
import { strings } from "@/lib/strings";
import { beginFeedbackAction, saveFeedbackAction } from "@/server/feedback/actions";

type RecorderState = "idle" | "requesting" | "recording" | "ready" | "sending";

const PREFERRED_MIME = "audio/webm;codecs=opus";
const FALLBACK_MIME = "audio/webm";
const UPLOAD_TYPE = "audio/webm";

/**
 * The floating feedback mic on every page (04-ui-spec § Navigation, M1-02).
 * It records up to three minutes, previews the take, then uploads it through a
 * signed URL and stores the row with its page context.
 */
export function FeedbackRecorder() {
  const router = useRouter();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const previewRef = useRef<string | null>(null);
  const startedAtRef = useRef(0);
  // The id and signed upload URL for this take. A retry after a lost response
  // reuses them, so it cannot create a duplicate feedback row (M1-02).
  const uploadRef = useRef<{ id: string; uploadUrl: string } | null>(null);
  // The generation of the in-flight send, so a double tap cannot send twice.
  const sendingRef = useRef<number | null>(null);
  // Bumped whenever the dialog resets, so late recorder events, permission
  // grants and sends from a previous take cannot touch the current one.
  const generationRef = useRef(0);

  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const childId = childIdFromPath(pathname ?? "");

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function clearPreview() {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    blobRef.current = null;
    setPreviewUrl(null);
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }

  function reset() {
    generationRef.current += 1;
    stopRecording();
    recorderRef.current = null;
    stopTracks();
    clearPreview();
    uploadRef.current = null;
    sendingRef.current = null;
    chunksRef.current = [];
    setState("idle");
    setElapsed(0);
    setDuration(0);
    setError(null);
    setSaved(false);
  }

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  // Stop automatically at the three-minute cap (M1-02).
  useEffect(() => {
    if (state !== "recording") return;
    const timer = window.setInterval(() => {
      const seconds = (performance.now() - startedAtRef.current) / 1000;
      setElapsed(Math.min(seconds, MAX_FEEDBACK_SECONDS));
      if (seconds >= MAX_FEEDBACK_SECONDS) stopRecording();
    }, 250);
    return () => window.clearInterval(timer);
  }, [state]);

  async function startRecording() {
    const generation = generationRef.current;
    setError(null);
    setSaved(false);
    clearPreview();
    uploadRef.current = null;
    chunksRef.current = [];

    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError(strings.feedback.record.unsupported);
      setState("idle");
      return;
    }

    const mimeType = MediaRecorder.isTypeSupported(PREFERRED_MIME)
      ? PREFERRED_MIME
      : MediaRecorder.isTypeSupported(FALLBACK_MIME)
        ? FALLBACK_MIME
        : null;
    if (!mimeType) {
      setError(strings.feedback.record.unsupported);
      setState("idle");
      return;
    }

    setState("requesting");
    let failed = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => {
        if (generation !== generationRef.current || failed) return;
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        // A reset stops the tracks already, and an errored take is discarded
        // by `failed`; neither may touch a newer recording's stream.
        if (generation !== generationRef.current || failed) return;
        stopTracks();

        const blob = new Blob(chunksRef.current, { type: UPLOAD_TYPE });
        chunksRef.current = [];
        if (blob.size === 0) {
          setError(strings.feedback.record.empty);
          setState("idle");
          return;
        }

        const seconds = Math.min(
          MAX_FEEDBACK_SECONDS,
          Math.max(1, Math.round((performance.now() - startedAtRef.current) / 1000)),
        );
        const url = URL.createObjectURL(blob);
        previewRef.current = url;
        blobRef.current = blob;
        setPreviewUrl(url);
        setDuration(seconds);
        setState("ready");
      };
      recorder.onerror = () => {
        if (generation !== generationRef.current) return;
        // A fatal recorder error can also fire `onstop`; `failed` makes that
        // handler discard the take and return to a usable idle state.
        failed = true;
        stopTracks();
        setError(strings.feedback.record.recordingFailed);
        setState("idle");
      };

      recorderRef.current = recorder;
      startedAtRef.current = performance.now();
      setElapsed(0);
      recorder.start(1000);
      setState("recording");
    } catch (caught) {
      failed = true;
      if (generation !== generationRef.current) return;
      recorderRef.current = null;
      stopTracks();
      setState("idle");
      const denied =
        caught instanceof DOMException &&
        (caught.name === "NotAllowedError" ||
          caught.name === "SecurityError" ||
          caught.name === "NotSupportedError");
      setError(
        denied ? strings.feedback.record.permissionDenied : strings.feedback.record.micFailed,
      );
    }
  }

  async function sendRecording() {
    const blob = blobRef.current;
    const generation = generationRef.current;
    if (!blob || sendingRef.current === generation) return;

    sendingRef.current = generation;
    setState("sending");
    setError(null);

    try {
      // Reuse this take's id and upload URL on a retry, so a lost response
      // cannot create a second row for the same recording.
      let upload = uploadRef.current;
      if (!upload) {
        const begin = await beginFeedbackAction(new FormData());
        if (generation !== generationRef.current) return;
        if (!begin.ok) {
          setError(begin.error.message);
          setState("ready");
          return;
        }
        upload = begin.data;
        uploadRef.current = upload;
      }

      await uploadFile(upload.uploadUrl, blob, UPLOAD_TYPE);
      if (generation !== generationRef.current) return;

      const form = new FormData();
      form.set("id", upload.id);
      form.set("durationS", String(duration));
      form.set("route", pathname || "/");
      if (childId) form.set("childId", childId);

      const result = await saveFeedbackAction(form);
      if (generation !== generationRef.current) return;
      if (!result.ok) {
        setError(result.error.message);
        setState("ready");
        return;
      }

      uploadRef.current = null;
      clearPreview();
      setSaved(true);
      setState("idle");
      router.refresh();
    } catch {
      if (generation !== generationRef.current) return;
      setError(strings.feedback.record.failed);
      setState("ready");
    } finally {
      if (sendingRef.current === generation) sendingRef.current = null;
    }
  }

  function openRecorder() {
    reset();
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
  }

  return (
    <>
      <button
        type="button"
        onClick={openRecorder}
        aria-label={strings.feedback.record.open}
        className="bg-primary text-primary-foreground hover:bg-primary/90 fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 flex size-12 items-center justify-center rounded-full shadow-lg md:right-6 md:bottom-6 print:hidden"
      >
        <Mic className="size-5" aria-hidden />
      </button>

      <dialog
        ref={dialogRef}
        onClose={reset}
        aria-labelledby="feedback-recorder-title"
        className="border-border bg-background text-foreground backdrop:bg-foreground/40 m-auto w-[min(92vw,28rem)] rounded-2xl border p-4 shadow-xl"
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <h2 id="feedback-recorder-title" className="text-lg font-semibold">
            {strings.feedback.record.title}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={strings.feedback.record.close}
            onClick={() => dialogRef.current?.close()}
          >
            <X aria-hidden />
          </Button>
        </div>

        <p className="text-muted-foreground text-sm">{strings.feedback.record.hint}</p>

        {error ? (
          <Alert tone="error" className="mt-3">
            {error}
          </Alert>
        ) : null}
        {saved ? (
          <Alert tone="success" className="mt-3">
            {strings.feedback.record.saved}
          </Alert>
        ) : null}

        <div className="mt-4 space-y-3">
          {state === "idle" && !saved ? (
            <Button type="button" className="h-12 w-full" onClick={startRecording} autoFocus>
              <Mic aria-hidden />
              {strings.feedback.record.start}
            </Button>
          ) : null}

          {state === "requesting" ? (
            <Button type="button" className="h-12 w-full" loading>
              {strings.feedback.record.starting}
            </Button>
          ) : null}

          {state === "recording" ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-sm font-medium">
                  <span className="bg-destructive size-2 animate-pulse rounded-full" aria-hidden />
                  {strings.feedback.record.recording}
                </span>
                <span role="timer" className="font-mono text-lg tabular-nums">
                  {formatDuration(elapsed)}{" "}
                  <span className="text-muted-foreground text-sm font-normal">
                    {strings.feedback.record.ofMax(formatDuration(MAX_FEEDBACK_SECONDS))}
                  </span>
                </span>
              </div>
              <Button
                type="button"
                variant="destructive"
                className="h-12 w-full"
                onClick={stopRecording}
              >
                <Square aria-hidden />
                {strings.feedback.record.stop}
              </Button>
            </>
          ) : null}

          {state === "ready" ? (
            <>
              <audio controls src={previewUrl ?? undefined} className="w-full" />
              <p className="text-muted-foreground text-sm">
                {strings.feedback.record.duration}: {formatDuration(duration)}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 flex-1"
                  onClick={startRecording}
                >
                  <RotateCcw aria-hidden />
                  {strings.feedback.record.reRecord}
                </Button>
                <Button type="button" className="h-12 flex-1" onClick={sendRecording}>
                  <Send aria-hidden />
                  {strings.feedback.record.send}
                </Button>
              </div>
            </>
          ) : null}

          {state === "sending" ? (
            <Button type="button" className="h-12 w-full" loading>
              {strings.feedback.record.sending}
            </Button>
          ) : null}

          {saved ? (
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              onClick={() => dialogRef.current?.close()}
            >
              {strings.feedback.record.close}
            </Button>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
