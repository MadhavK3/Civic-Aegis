const read = (value: string | undefined) => value?.trim() ?? '';

const name = read(import.meta.env.VITE_OPERATOR_NAME) || 'Operator';

/** Who is using this dashboard, set in the frontend environment file. */
export const OPERATOR = {
  name,
  initials: name.split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase(),
  team: read(import.meta.env.VITE_TEAM_NAME),
  institute: read(import.meta.env.VITE_INSTITUTE_NAME)
};
