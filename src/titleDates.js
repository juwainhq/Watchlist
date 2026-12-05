// Only accept actual timestamps from the database/cache, never a fabricated
// current date that would make an old title look newly published.
export function creationTime(value) {
  if(typeof value !== 'string'||value.length>64||!/^\d{4}-\d{2}-\d{2}T/u.test(value))return null;
  const time=Date.parse(value);
  return Number.isFinite(time)?time:null;
}
