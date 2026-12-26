// The notice board. Shanti Nagar and everything on this page are invented for the demo.
export const NOTICES = [
  { id: 'water', title: 'No water on Lane 3 since Monday', detail: 'Homes 12 to 30 on Lane 3 have had no tap water since Monday morning.', pincode: '415001' },
  { id: 'light', title: 'Three streetlights out near the park', detail: 'The lights on the park road have been off for a week.', pincode: '415001' },
  { id: 'meeting', title: 'Residents meeting on Sunday', detail: 'Sunday at 5 PM in the community hall. We will talk about parking.', pincode: '415001' },
];

/** The notices as the page shows them, and the page's own link to VishwaGuru. */
export function readNotices() {
  return {
    note: 'Shanti Nagar is an invented neighbourhood. These notices are sample data.',
    notices: NOTICES,
    vishwaguruPage: document.querySelector('#vishwaguru-link').href,
  };
}

/** Show the notices on the page. */
export function renderNotices() {
  document.querySelector('#notices').replaceChildren(...NOTICES.map((notice) => {
    const item = document.createElement('li');
    const title = document.createElement('h3');
    title.textContent = notice.title;
    const detail = document.createElement('p');
    detail.textContent = `${notice.detail} Pincode ${notice.pincode}.`;
    item.append(title, detail);
    return item;
  }));
}

if (typeof document !== 'undefined') renderNotices();
