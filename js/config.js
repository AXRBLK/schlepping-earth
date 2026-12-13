// Schlepping.Earth runtime config. All three values are public by design (they ship to
// the browser); lock the Maps key to your site's referrer and the OAuth client to
// your site's origin in Google Cloud. Leave API_URL empty to run in demo mode.
window.SCHLEP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbymsagupz1wMW2-74vm_ubvG8Hatqc-rpkM7Dpy_MzmP7vQu98RWTYDEV6n_AJb0M7z/exec', // Apps Script web app. Empty = demo mode with sample data.
  GOOGLE_CLIENT_ID: '377837442308-5poqsbq30llf6osho25rp5e7msgo9b4s.apps.googleusercontent.com', // OAuth web client, for Google Sign-In.
  MAPS_API_KEY: 'AIzaSyArNkmmipwyi_rtbjDkVdsk8rYmK0SR7vY', // Restricted to this site's referrers; Maps JavaScript + Geocoding APIs only.
};
