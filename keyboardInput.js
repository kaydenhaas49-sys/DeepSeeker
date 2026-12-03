const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** Return true when keyboard focus belongs to an editable control. */
export function isTextEntryTarget(target) {
  if (!target) return false;

  const tagName = String(target.tagName || "").toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }
  if (target.isContentEditable === true) return true;

  return typeof target.closest === "function" &&
    Boolean(target.closest(TEXT_ENTRY_SELECTOR));
}

/** Only Escape during an unfinished cave-map load should cancel that load. */
export function shouldCancelPendingCaveLoad(eventCode, testMapActive, caveLoaded) {
  return eventCode === "Escape" && testMapActive === true && caveLoaded === false;
}
