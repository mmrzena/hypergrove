/**
 * Formats a timestamp into a human-readable "time ago" string
 * @param timestamp ISO timestamp string
 * @returns Formatted string like "2 minutes ago", "3 days ago", etc.
 */
export function formatTimeAgo(timestamp: string): string {
	const now = new Date();
	const past = new Date(timestamp);
	const diffMs = now.getTime() - past.getTime();

	const seconds = Math.floor(diffMs / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	const weeks = Math.floor(days / 7);
	const months = Math.floor(days / 30);
	const years = Math.floor(days / 365);

	if (years > 0) {
		return `${years} year${years > 1 ? 's' : ''} ago`;
	} else if (months > 0) {
		return `${months} month${months > 1 ? 's' : ''} ago`;
	} else if (weeks > 0) {
		return `${weeks} week${weeks > 1 ? 's' : ''} ago`;
	} else if (days > 0) {
		return `${days} day${days > 1 ? 's' : ''} ago`;
	} else if (hours > 0) {
		return `${hours} hour${hours > 1 ? 's' : ''} ago`;
	} else if (minutes > 0) {
		return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
	} else {
		return 'just now';
	}
}

export function formatShortAge(timestamp: string, now: Date = new Date()): string {
	const diffMs = now.getTime() - new Date(timestamp).getTime();
	if (!Number.isFinite(diffMs)) {
		return '';
	}
	const minutes = Math.floor(diffMs / 60000);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	if (days >= 365) return `${Math.floor(days / 365)}y`;
	if (days >= 30) return `${Math.floor(days / 30)}mo`;
	if (days >= 7) return `${Math.floor(days / 7)}w`;
	if (days > 0) return `${days}d`;
	if (hours > 0) return `${hours}h`;
	if (minutes > 0) return `${minutes}m`;
	return 'now';
}
