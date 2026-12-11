// Claude edition stand-in for Node's 'fs'. The page has no local disk, so the
// "approved workspace" tool reports that clearly instead of failing silently.

const NO_DISK = 'The local workspace is not available when the HQ runs inside Claude. Use a project brief, an attached file, or ask Claude in chat to read your repository.';

function noDisk(): never {
  throw new Error(NO_DISK);
}

export const existsSync = (): boolean => false;
export const readdirSync = noDisk;
export const statSync = noDisk;
export const readFileSync = noDisk;
export const cpSync = noDisk;

const fsShim = { existsSync, readdirSync, statSync, readFileSync, cpSync };
export default fsShim;
