/* MyFKLab bootstrap: initial data load plus idempotent loader for the
   admin/staff power tools (assets injected here so index.html stays untouched). */
(function loadAdminPowerTools(){
  var cssHref='/frontend/admin/admin-tools.css';
  if(!document.querySelector('link[href="'+cssHref+'"]')){
    var link=document.createElement('link');link.rel='stylesheet';link.href=cssHref;link.id='adminToolsStyles';document.head.appendChild(link);
  }
  var jsSrc='/frontend/admin/approval-queue.js';
  if(!document.getElementById('adminPowerToolsScript')&&!document.querySelector('script[src="'+jsSrc+'"]')){
    var script=document.createElement('script');script.id='adminPowerToolsScript';script.src=jsSrc;document.head.appendChild(script);
  }
})();
load().catch(e=>toast('Database connection failed: '+e.message));
