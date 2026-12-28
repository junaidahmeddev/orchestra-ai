export interface TitleUpdateResolution {
  nextName: string;
  shouldSave: boolean;
}

/**
 * Normalizes an edited workflow title input and determines whether a persistence
 * call is actually needed against the current workflow name.
 */
export function resolveWorkflowTitleUpdate(
  titleInput: string,
  currentWorkflowName: string
): TitleUpdateResolution {
  const nextName = titleInput.trim() || "Untitled Workflow";
  return {
    nextName,
    shouldSave: nextName !== currentWorkflowName,
  };
}
