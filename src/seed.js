import bcrypt from 'bcrypt';
import { BCRYPT_ROUNDS, STATUS, STATUS_FLOW } from './constants.js';

export const DEMO_ACCOUNTS = Object.freeze([
  { name: 'Mona Khalil',   email: 'agent1@helpdesk.test',   password: 'Agent123!',   role: 'agent' },
  { name: 'Youssef Adel',  email: 'agent2@helpdesk.test',   password: 'Agent123!',   role: 'agent' },
  { name: 'Sara Ahmed',    email: 'student1@helpdesk.test', password: 'Student123!', role: 'student' },
  { name: 'Omar Hassan',   email: 'student2@helpdesk.test', password: 'Student123!', role: 'student' },
]);

const FAQS = [
  ['How do I reset my university portal password?',
   'Go to the portal login page and choose "Forgot password". A reset link is sent to your university email and is valid for 30 minutes. If you no longer have access to that email, submit an IT ticket.', 'IT'],
  ['How do I connect to campus Wi-Fi?',
   'Select the "MSA-Students" network and sign in with your student ID and portal password. On Android choose PEAP / MSCHAPv2 and "Do not validate" for the certificate.', 'IT'],
  ['My email inbox is full. What can I do?',
   'Delete large attachments and empty the Deleted Items folder. Your quota is 50 GB; IT cannot increase it for students.', 'IT'],
  ['How can I add or drop a course?',
   'Use the Registration section of the portal during the add/drop window (the first two weeks of the semester). After the window closes you need your advisor\'s approval and a Registration ticket.', 'Registration'],
  ['How do I get an official enrolment letter?',
   'Request it from the Registration section of the portal. Letters are ready within 3 working days and can be collected from the Student Affairs desk.', 'Registration'],
  ['How do I appeal a final grade?',
   'Submit an Academic ticket within 7 days of results being published, stating the course code and the reason for the appeal. The course coordinator will review it.', 'Academic'],
  ['What should I do if I miss an exam because I was ill?',
   'Submit an Academic ticket with a medical certificate within 48 hours of the exam. The faculty will decide whether a make-up exam is approved.', 'Academic'],
  ['How do I report a broken air conditioner or projector in a classroom?',
   'Submit a Facilities ticket with the building and room number. Urgent safety issues (water leaks, exposed wires) should also be reported to campus security.', 'Facilities'],
  ['Where can I book a study room in the library?',
   'Study rooms are booked at the library front desk for up to 2 hours per day per student. Bring your student ID card.', 'Facilities'],
];

/** Minutes-ago helper so sample data has a realistic timeline. */
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

/**
 * Wipe and fill the database with demo data. Used by `npm run seed` and the tests.
 * @param {import('better-sqlite3').Database} db
 */
export function seed(db, { rounds = BCRYPT_ROUNDS } = {}) {
  const run = db.transaction(() => {
    db.exec('DELETE FROM ticket_history; DELETE FROM replies; DELETE FROM tickets; DELETE FROM faqs; DELETE FROM users;');
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('users','faqs','tickets','replies','ticket_history');");

    const insUser = db.prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)');
    const ids = {};
    for (const a of DEMO_ACCOUNTS) {
      const hash = bcrypt.hashSync(a.password, rounds);
      ids[a.email] = Number(insUser.run(a.name, a.email, hash, a.role, ago(60 * 24 * 30)).lastInsertRowid);
    }
    const agent1 = ids['agent1@helpdesk.test'];
    const agent2 = ids['agent2@helpdesk.test'];
    const sara = ids['student1@helpdesk.test'];
    const omar = ids['student2@helpdesk.test'];

    const insFaq = db.prepare('INSERT INTO faqs (question, answer, category) VALUES (?, ?, ?)');
    for (const f of FAQS) insFaq.run(...f);

    const insTicket = db.prepare(`INSERT INTO tickets
      (student_id, title, category, priority, description, status, assignee_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insHist = db.prepare('INSERT INTO ticket_history (ticket_id, from_status, to_status, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)');
    const insReply = db.prepare('INSERT INTO replies (ticket_id, author_id, body, created_at) VALUES (?, ?, ?, ?)');

    /**
     * Create a ticket and walk it through the status flow up to `status`,
     * writing history rows (and replies) along the way.
     */
    function ticket({ student, title, category, priority, description, status, assignee = null, startedMinAgo, replies = [] }) {
      const created = ago(startedMinAgo);
      const target = STATUS_FLOW.indexOf(status);
      let t = startedMinAgo;
      const id = Number(insTicket.run(student, title, category, priority, description, STATUS.OPEN, assignee, created, created).lastInsertRowid);
      insHist.run(id, null, STATUS.OPEN, student, created);
      let last = created;
      for (const r of replies) {
        t -= 30; last = ago(t);
        insReply.run(id, r.author, r.body, last);
      }
      for (let i = 1; i <= target; i += 1) {
        t -= 45; last = ago(t);
        insHist.run(id, STATUS_FLOW[i - 1], STATUS_FLOW[i], assignee ?? agent1, last);
      }
      db.prepare('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?').run(status, last, id);
      return id;
    }

    ticket({
      student: sara, title: 'Cannot log in to the student portal', category: 'IT', priority: 'High', status: STATUS.OPEN,
      description: 'Since this morning the portal says my password is wrong, even after I reset it twice.',
      startedMinAgo: 90,
    });
    ticket({
      student: sara, title: 'Projector not working in room B-204', category: 'Facilities', priority: 'Medium',
      status: STATUS.IN_PROGRESS, assignee: agent2, startedMinAgo: 60 * 26,
      description: 'The projector in B-204 shows "no signal" with every laptop. We have a presentation on Thursday.',
      replies: [{ author: agent2, body: 'Thanks, Sara. A technician is scheduled to check the room tomorrow at 10:00.' }],
    });
    ticket({
      student: sara, title: 'Grade appeal for CSE362c midterm', category: 'Academic', priority: 'Low',
      status: STATUS.CLOSED, assignee: agent1, startedMinAgo: 60 * 24 * 9,
      description: 'I believe question 4 of my midterm was marked incorrectly. Could it be reviewed?',
      replies: [
        { author: agent1, body: 'The coordinator reviewed question 4 and added 3 marks. Your updated grade is on the portal.' },
        { author: sara, body: 'I can see it now, thank you!' },
      ],
    });
    ticket({
      student: omar, title: 'Need to add a course after the add/drop window', category: 'Registration', priority: 'High',
      status: STATUS.OPEN, startedMinAgo: 240,
      description: 'My advisor approved adding CSE5531, but the add/drop window has closed. How can I register?',
    });
    ticket({
      student: omar, title: 'Campus Wi-Fi keeps disconnecting', category: 'IT', priority: 'Medium',
      status: STATUS.RESOLVED, assignee: agent1, startedMinAgo: 60 * 24 * 3,
      description: 'In the library my laptop drops the MSA-Students network every few minutes.',
      replies: [{ author: agent1, body: 'We replaced the access point on the library 2nd floor. Please let us know if it happens again.' }],
    });
  });
  run();
}
