/** Rejects when the browser does not allow it, for example on a page without https. */
export const copy = async (text: string) => navigator.clipboard.writeText(text);
