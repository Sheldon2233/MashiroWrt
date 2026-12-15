/* mashiro dashboard navigation */
const loadArgonMenu = () => ui.menu.load().then(L.bind(this.render, this));
if (self === top && document.body.dataset.page === 'admin-status-glass' &&
    document.documentElement.classList.contains('mg-garden-theme')) {
    // The dashboard mounts its own navigation. Retain native navigation as a
    // recovery path if the dashboard view fails to mount.
    setTimeout(() => {
        if (!document.querySelector('#mainmenu .mg-refnav')) loadArgonMenu();
    }, 5000);
} else {
    loadArgonMenu();
}
/* end mashiro dashboard navigation */
