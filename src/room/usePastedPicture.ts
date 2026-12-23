import { useEffect } from "react";

// Pasting or dropping a picture anywhere on the page. `take` is null while there's nothing to send it
// for; a dropped file is still caught, because the browser would leave the room to show it.
export function usePastedPicture(take: ((file: File) => void) | null) {
  useEffect(() => {
    const receive = (event: Event, data: DataTransfer | null) => {
      const file = data?.files[0];
      if (!file) return;
      event.preventDefault();
      take?.(file);
    };
    const paste = (event: ClipboardEvent) => receive(event, event.clipboardData);
    const drop = (event: DragEvent) => receive(event, event.dataTransfer);
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); // says a drop is welcome
    };
    window.addEventListener("paste", paste);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("paste", paste);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [take]);
}
