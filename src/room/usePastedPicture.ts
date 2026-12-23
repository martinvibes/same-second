import { useEffect } from "react";

// A box for typing in, which a paste with words in it is meant for.
const typesIn = (box: EventTarget | null) => box instanceof Element && box.matches("textarea, input:not([type=radio])");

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
    const paste = (event: ClipboardEvent) => {
      // Copying from a page or a document can bring a picture along with the words.
      if (!(typesIn(event.target) && event.clipboardData?.getData("text"))) receive(event, event.clipboardData);
    };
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
