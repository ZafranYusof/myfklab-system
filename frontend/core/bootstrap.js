/* MyFKLab bootstrap: initial data load plus idempotent loader for the
   admin/staff power tools (assets injected here so index.html stays untouched). */
(function loadAdminPowerTools(){
  var cssHref='/frontend/admin/admin-tools.css?v=swiss-20261230a';
  if(!document.querySelector('link[href="'+cssHref+'"]')){
    var link=document.createElement('link');link.rel='stylesheet';link.href=cssHref;link.id='adminToolsStyles';document.head.appendChild(link);
  }
  var jsSrc='/frontend/admin/approval-queue.js?v=4b8e0d7';
  if(!document.getElementById('adminPowerToolsScript')&&!document.querySelector('script[src="'+jsSrc+'"]')){
    var script=document.createElement('script');script.id='adminPowerToolsScript';script.src=jsSrc;document.head.appendChild(script);
  }
})();
// Public landing must not call protected API endpoints before authentication.
if(sessionStorage.getItem('myfklab_token'))load().catch(()=>{});
