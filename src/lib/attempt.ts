import { readCode, linkTo } from './codes.ts';
import { lockFor } from './secret.ts';

const cloud = () => import('./cloud.ts');

/** Resolves with a message when it did not work. */
export type Attempt = () => Promise<string | null>;

/** Runs something that needs the internet. Resolves with a message when it did not work. */
export async function attempt(action: () => Promise<unknown>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    return cloud().then(
      ({ explain }) => explain(error),
      () => 'You’re offline. Your notes are safe on this device.',
    );
  }
}

/** Finds out what a code is for, and goes there. Resolves with a message when it is for nothing. */
export async function goTo(input: string): Promise<string | null> {
  const code = readCode(input);
  if (!code) return 'That doesn’t look like a code. A code has 8 numbers.';
  let problem: string | null = null;
  const failed = await attempt(async () => {
    const [{ readPerson, readOrg }, { id }] = await Promise.all([cloud(), lockFor(code)]);
    const [org, person] = await Promise.all([readOrg(id), readPerson(id)]);
    if (org || person) location.href = linkTo(org ? 'org' : 'note', code);
    else problem = 'Nothing has that code. Check the 8 numbers.';
  });
  return failed ?? problem;
}
