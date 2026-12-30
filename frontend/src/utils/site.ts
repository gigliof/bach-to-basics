/** Where the app is served from, and what it has behind it */

/** One of the app's own files. The app may live in a folder of its site (see README, "Public link") */
export const appFile = (path: string) => import.meta.env.BASE_URL + path;

/** Built for a site that only serves files, there's nothing to read scans or make PDFs with */
export const HAS_SERVER = !import.meta.env.VITE_NO_SERVER;
