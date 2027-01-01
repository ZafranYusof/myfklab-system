/* MyFKLab bootstrap: initial data load.

   The admin/staff power tools used to be injected here as a 27th and 28th
   request after the page was already interactive (approval-queue.js + its
   stylesheet). They are now part of the main bundle and the CSS bundle, so
   nothing is fetched at runtime. */
// Public landing must not call protected API endpoints before authentication.
if(sessionStorage.getItem('myfklab_token'))load().catch(()=>{});
