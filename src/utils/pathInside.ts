import path from 'path';

export function isPathInside(dir: string, root: string): boolean {
	const relative = path.relative(root, dir);
	return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
