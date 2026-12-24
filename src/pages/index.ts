import { Home } from './Home.tsx';
import { MyNotes } from './MyNotes.tsx';
import { OrgPage } from './OrgPage.tsx';

/** `data-page` on the body of each HTML file says which one it is. */
export const pages = { home: Home, note: MyNotes, org: OrgPage };
export type PageName = keyof typeof pages;
