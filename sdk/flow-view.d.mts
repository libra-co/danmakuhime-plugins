export function mountFlow(
  root: HTMLElement,
  project: { sender: unknown; receiver: unknown; plan: unknown },
  onDirty?: (dirty: boolean) => void,
): () => void;
