// Shared by update manifests, the feedback envelope and diagnostic events.
export const desktopVersionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-(?:beta|rc)\.[1-9]\d{0,5})?$/;
export const runtimeVersionPattern = new RegExp(
  desktopVersionPattern.source + "|^dev$",
);
