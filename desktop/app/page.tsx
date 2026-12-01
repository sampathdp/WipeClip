"use client";

import { useCallback, useState } from "react";
import VideoEditor, { type IncomingRecording, type IncomingStudio } from "@/components/editor/VideoEditor";
import ScreenRecorder from "@/components/recorder/ScreenRecorder";
import HighlightsStudio from "@/components/studio/HighlightsStudio";
import ImageTools from "./ImageTools";
import type { RecordingBundle } from "@/lib/recorder/bundle";

/** The desktop app opens straight into the WipeClip editor, which ships
 * only here (the website just links to the download).
 *
 * The screen recorder (desktop only) opens over the editor, which stays
 * mounted underneath so an open project isn't lost; a finished recording
 * is handed to the editor as a new project. The image tools and the
 * Gaming Highlights Studio open over it the same way; the Studio hands its
 * videos and moments to the editor as a new project.
 */
export default function DesktopEditorPage() {
  const [recording, setRecording] = useState(false);
  const [imageTools, setImageTools] = useState(false);
  const [incoming, setIncoming] = useState<IncomingRecording | null>(null);
  const [studio, setStudio] = useState(false);
  const [fromStudio, setFromStudio] = useState<IncomingStudio | null>(null);

  const openInEditor = useCallback((bundle: RecordingBundle) => {
    setIncoming({ key: Date.now(), bundle });
    setRecording(false);
  }, []);

  const imported = useCallback((key: number) => {
    // The editor shows its own error on the import screen if it failed.
    setIncoming((cur) => (cur?.key === key ? null : cur));
  }, []);

  const studioImported = useCallback((key: number) => {
    setFromStudio((cur) => (cur?.key === key ? null : cur));
  }, []);

  return (
    <>
      <VideoEditor
        onRecord={() => setRecording(true)}
        onImageTools={() => setImageTools(true)}
        onStudio={() => setStudio(true)}
        incomingRecording={incoming}
        onRecordingImported={imported}
        incomingStudio={fromStudio}
        onStudioImported={studioImported}
        suspended={recording || imageTools || studio}
      />
      {imageTools && <ImageTools onClose={() => setImageTools(false)} />}
      {studio && (
        <HighlightsStudio
          onClose={() => setStudio(false)}
          onOpenInEditor={(h) => {
            setFromStudio(h);
            setStudio(false);
          }}
        />
      )}
      {recording && <ScreenRecorder onClose={() => setRecording(false)} onOpenInEditor={openInEditor} />}
    </>
  );
}
