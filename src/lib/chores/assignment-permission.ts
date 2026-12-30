/** Changing a task's lifecycle is reserved for its assigned roommate(s).
 * Room owners/admins retain separate management/reassign permissions.
 */
export function isTaskAssignedTo(
  userId: string | null | undefined,
  primary: string | null,
  coAssignees: readonly string[],
): boolean {
  return Boolean(userId && (primary === userId || coAssignees.includes(userId)));
}
