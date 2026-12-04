import {sections} from './seed.js';

// Personal ratings use a singular "Favorite" in the editor, while the public
// collection keeps its existing "Favorites" section and database mapping.
export const myTakeOptions = sections.map(value => ({value, label:value === 'Favorites' ? 'Favorite' : value}));
export const sectionAnchor = group => sections.includes(group) ? `section-${group.toLowerCase()}` : 'collection';
export const publicationMessage = ({title, type, group}) => `${title.trim()} has been added to ${type} → ${group}.`;
