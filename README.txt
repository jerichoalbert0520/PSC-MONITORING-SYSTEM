Open index.html in Chrome, Edge or Firefox. Internet is needed for charts and fonts.
Demo logins: admin/admin123, staff/staff123, viewer/viewer123. Change these.
Start by adding Representatives, then Sessions, then attendance, motions and evaluations.
Prototype only: roles are enforced in the browser and are NOT secure. Data stays in one browser (LocalStorage).
For production, use server-side authentication and authorization (e.g. Supabase Auth with Row Level Security) and replace js/storage.js (calls will become async).
