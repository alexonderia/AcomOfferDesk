const REQUEST_DETAILS_PATH_RE = /^\/requests\/(?!create$)([^/]+)$/;
const decodePathSegment = (segment: string): string => {
    try {
        return decodeURIComponent(segment);
    }
    catch {
        return segment;
    }
};
export const matchRequestDetailsPath = (pathname: string): string | null => {
    const match = pathname.match(REQUEST_DETAILS_PATH_RE);
    return match?.[1] ? decodePathSegment(match[1]) : null;
};
export const isRequestDetailsPath = (pathname: string): boolean => matchRequestDetailsPath(pathname) !== null;
