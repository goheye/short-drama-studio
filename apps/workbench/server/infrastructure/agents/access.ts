// Only adapters choose a profile. Requests and model output never set permissions.
export const discussionAccess = {
  sandbox: 'read-only',
  approvalPolicy: 'never',
  tools: 'Read',
  permissionMode: 'dontAsk',
} as const
export const taskAccess = {
  sandbox: 'workspace-write',
  approvalPolicy: 'never',
  tools: 'Read,Write',
  permissionMode: 'dontAsk',
} as const
