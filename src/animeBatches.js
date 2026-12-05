import {sections} from './seed.js';
export const ANIME_BATCH_SIZE = 30;

// A deep category link starts with that category, not hundreds of cards above
// it. Other categories retain their headings/counts and load when approached.
export function initialAnimeBatches(groups,preferred,limit = ANIME_BATCH_SIZE) {
  const order = sections.includes(preferred) ? [preferred,...sections.filter(section=>section!==preferred)] : sections;
  const counts = Object.fromEntries(sections.map(section=>[section,0]));
  let remaining = limit;
  for (const section of order) {
    counts[section] = Math.min(groups[section]?.length || 0,remaining);
    remaining -= counts[section];
  }
  return counts;
}
export function growAnimeBatch(counts,section,total) {
  return {...counts,[section]:Math.min(total,(counts[section] || 0)+ANIME_BATCH_SIZE)};
}
