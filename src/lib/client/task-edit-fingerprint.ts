interface TaskEditFields {
  title: string;
  area: string;
  frequency: string;
  rotationEnabled: boolean;
  rotationMode: string;
  rotationOrder?: string[];
}

/** Rotation order is intentional: unlike bill participants, do not sort it. */
export function taskEditFingerprint(fields: TaskEditFields): string | null {
  if (!fields.rotationOrder?.length) return null;
  return JSON.stringify([
    fields.title, fields.area, fields.frequency,
    fields.rotationEnabled, fields.rotationMode, fields.rotationOrder,
  ]);
}

