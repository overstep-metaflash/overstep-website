import posts from '../../static/legacy-posts.json';
import { redirectTarget } from './redirects.mjs';

export default {
  fetch(request) {
    const target = redirectTarget(request.url, posts);
    return target ? Response.redirect(target, 301) : fetch(request);
  },
};
