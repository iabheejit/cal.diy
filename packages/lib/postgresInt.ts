// Postgres INT4 max; larger ids would otherwise surface as a 500 from the database instead of not matching.
export const MAX_POSTGRES_INT = 2147483647;
