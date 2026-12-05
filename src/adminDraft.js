// A new object for every entry: never carry a saved/provider identity or any
// personal fields from the previous title into the next publication.
export function newTitleDraft() {
  return {title:'',type:'TV Shows',group:'Favorites',year:'',genre:'',description:'',poster:'',rating:'',note:'',malId:'',malScore:'',watchStatus:''};
}
