import moviePosters from './moviePosters.json';

const source = {
  Psych: 'https://image.tmdb.org/t/p/w500/dD7Wy1RKutzATogW4OV4ttcnxbU.jpg',
  Chuck: 'https://image.tmdb.org/t/p/w500/t6rElWJ9EJAt5D5SMOw4ixHM38L.jpg',
  'Modern Family': 'https://cdn1.clickthecity.com/images/tv/poster/600/1774.jpg',
  'Boy Meets World': 'https://image.tmdb.org/t/p/w500/k1vbAJBnTNWQICRFX767TNrbg1V.jpg',
  'The Rookie': 'https://image.tmdb.org/t/p/w500/6hChiX0vIjWY4y2kz1WndHVMsDu.jpg',
  'The Office (US)': 'https://media.senscritique.com/media/000009522844/source_big/The_Office_US.jpg',
  'Queen of Tears': 'https://www.arageek.com/_next/image?q=75&url=https%3A%2F%2Fcdn.arageek.com%2Fmagazine%2FQueen-Of-Tears.jpg&w=2048',
  'Business Proposal': 'https://a.ksd-i.com/a/2022-02-07/139755-933391.jpg',
  'Sweet Home Alabama': 'https://www.chroniquedisney.fr/imgFiliale/touchstone/2002-fashion-01.jpg',
  'A Lot Like Love': 'https://images.moviesanywhere.com/ed47a947533646c6984b20685d8fd308/022c9075-9123-420d-8e8e-8081b4e261e9.jpg',
  'The Art of Getting By': 'https://m.media-amazon.com/images/M/MV5BNDg3NzE5NTU3MV5BMl5BanBnXkFtZTcwNjY1NTgxNQ%40%40._V1_FMjpg_UX1000_.jpg',
};
import {raw, sections} from './seed.js';
export {sections} from './seed.js';
export const collection = Object.fromEntries(Object.entries(raw).map(([type, groups]) => [type,Object.fromEntries(Object.entries(groups).map(([group, entries]) => [group,entries.map(([title,year,genre,note]) => ({title,year,genre,note,type,group,poster:source[title] || moviePosters[title.toLowerCase()]?.poster}))]))]));
