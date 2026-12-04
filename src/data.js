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
// Entries preserve the reactions and notes from the supplied watchlist.
const raw = {
  'TV Shows': {
    Favorites: [ ['Psych','2006','Comedy · Crime','#1 favorite'],['Chuck','2007','Action · Comedy','#2 favorite'],['Modern Family','2009','Comedy · Family','#3 favorite'],['Boy Meets World','1993','Comedy · Family','A most beloved show'],['The Mentalist','2008','Crime · Drama'],['Superstore','2015','Comedy'],['Brooklyn Nine-Nine','2013','Comedy · Crime'],['The Office (US)','2005','Comedy'],['The Rookie','2018','Crime · Drama'] ],
    Liked: [['Stranger Things','2016','Drama · Sci-Fi'],['Wednesday','2022','Comedy · Mystery'],['Raising Hope','2010','Comedy'],['The Big Bang Theory','2007','Comedy'],['Young Sheldon','2017','Comedy · Family']],
    Decent: [['How I Met Your Mother','2005','Comedy · Romance'],['Parks and Recreation','2009','Comedy'],['Silicon Valley','2014','Comedy'],['Arrested Development','2003','Comedy'],['Better Off Ted','2009','Comedy'],['Castle','2009','Crime · Drama','Liked early on; became boring after season 2'],['Parenthood','2010','Drama · Family','Skipped seasons 5–6'],['Scorpion','2014','Action · Drama'],['Monk','2002','Comedy · Crime','6/10; stopped after season 2'],['Scrubs','2001','Comedy · Drama','Season 1 was mediocre'],['Mythic Quest','2020','Comedy','Around 4/10'],['Friends','1994','Comedy · Romance','Unfinished; became boring'],['Ugly Betty','2006','Comedy · Drama','Liked the first ~10 episodes'],['Life','2007','Crime · Drama','Liked somewhat; wanted more romance']],
    Disliked: [['New Girl','2011','Comedy'],['Community','2009','Comedy'],['The Good Place','2016','Comedy · Fantasy'],['The Middle','2009','Comedy · Family'],['White Collar','2009','Crime · Drama'],['Lucifer','2016','Crime · Fantasy'],['Greek','2007','Comedy · Drama','Stopped around episode 7'],['Felicity','1998','Drama','Stopped after episodes 1–2'],['iZombie','2015','Comedy · Crime'],['Burn Notice','2007','Action · Drama','Dropped after 2 seasons'],['Bones','2005','Crime · Drama','Stopped after episode 2'],['Happy Endings','2011','Comedy'],['Reaper','2007','Comedy · Fantasy','Disliked the first 2 episodes'],['Elementary','2012','Crime · Drama','Liked it, but dropped due to lack of romance'],['Suits','2011','Drama','Watched seasons 1–3; skipped seasons 5–6']]
  },
  'K-Dramas': {
    Favorites: [['Queen of Tears','2024','Romance · Drama'],['Business Proposal','2022','Comedy · Romance'],['My First First Love','2019','Romance · Drama'],['Secret Life of My Secretary','2019','Comedy · Romance']],
    Liked: [['What’s Wrong with Secretary Kim','2018','Comedy · Romance'],['King the Land','2023','Comedy · Romance'],['Our Beloved Summer','2021','Romance · Drama'],['Marry My Husband','2024','Romance · Drama'],['Hometown Cha-Cha-Cha','2021','Comedy · Romance','Liked until around episode 10']],
    Decent: [['Romance Is a Bonus Book','2019','Comedy · Romance']],
    Disliked: [['Crash Landing on You','2019','Comedy · Romance'],['Strong Woman Do Bong Soon','2017','Comedy · Romance'],['Vincenzo','2021','Comedy · Crime','Didn’t enjoy the first 2 episodes'],['Crazy Love','2022','Comedy · Romance']]
  },
  Movies: {
    Favorites: [['Sweet Home Alabama','2002','Comedy · Romance'],['The Proposal','2009','Comedy · Romance'],['Just Go with It','2011','Comedy · Romance'],['Leap Year','2010','Comedy · Romance'],['The Rebound','2009','Comedy · Romance'],['No Reservations','2007','Comedy · Romance'],['A Lot Like Love','2005','Comedy · Romance'],['The Switch','2010','Comedy · Romance'],['Just Friends','2005','Comedy · Romance'],['The Art of Getting By','2011','Drama · Romance'],['What If / The F Word','2013','Comedy · Romance'],['Stranger Than Fiction','2006','Comedy · Drama','8/10'],['Ruby Sparks','2012','Comedy · Romance','7.5/10']],
    Liked: [['Life as We Know It','2010','Comedy · Romance'],['Music and Lyrics','2007','Comedy · Romance'],['Definitely, Maybe','2008','Comedy · Romance'],['The Holiday','2006','Comedy · Romance'],['The Girl Next Door','2004','Comedy · Romance']],
    Decent: [['How to Lose a Guy in 10 Days','2003','Comedy · Romance'],['Two Weeks Notice','2002','Comedy · Romance'],['The Ugly Truth','2009','Comedy · Romance'],['The Wedding Singer','1998','Comedy · Romance'],['10 Things I Hate About You','1999','Comedy · Romance'],['The Perfect Man','2005','Comedy · Romance'],['She’s Out of My League','2010','Comedy · Romance'],['Adventureland','2009','Comedy · Drama','7/10'],['The Spectacular Now','2013','Drama · Romance','7/10; ending felt empty and unfinished']],
    Disliked: [['27 Dresses','2008','Comedy · Romance'],['You Again','2010','Comedy'],['Flipped','2010','Comedy · Romance'],['Nick and Norah’s Infinite Playlist','2008','Comedy · Romance','4.5/10'],['13 Going on 30','2004','Comedy · Romance'],['The Longest Week','2014','Comedy · Drama'],['About Time','2013','Comedy · Romance','6/10'],['Safety Not Guaranteed','2012','Comedy · Drama','4.5/10'],['Palm Springs','2020','Comedy · Romance','2/10'],['Dan in Real Life','2007','Comedy · Romance','5/10']]
  }
};
export const sections = ['Favorites','Liked','Decent','Disliked'];
export const collection = Object.fromEntries(Object.entries(raw).map(([type, groups]) => [type,Object.fromEntries(Object.entries(groups).map(([group, entries]) => [group,entries.map(([title,year,genre,note]) => ({title,year,genre,note,type,group,poster:source[title] || moviePosters[title.toLowerCase()]?.poster}))]))]));
