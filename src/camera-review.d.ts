export function mountReview(root: HTMLElement, apiFetch: (path: string, options?: RequestInit) => Promise<Response>, options?: { connectionErrorMessage?: string }): () => void;
