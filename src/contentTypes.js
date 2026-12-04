export const contentTypes = ['TV Shows', 'K-Dramas', 'Movies', 'Anime'];

export const ratingSource = item => item?.type === 'Anime' ? 'MAL' : 'TMDB';
