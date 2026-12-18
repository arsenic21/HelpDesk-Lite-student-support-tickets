// HelpDesk Lite front end: vanilla ES modules, one explicit state object,
// render functions that rebuild the DOM from state using safe DOM helpers.
import { api, ApiError } from './api.js';
import { h, mount, formatDate, debounce, slug } from './dom.js';

// ---------------------------------------------------------------------------
// State: the single source of truth for the UI.
// ---------------------------------------------------------------------------
export const state = {
  user: null,               // { id, name, email, role } or null (from GET /api/auth/me)
  meta: { categories: [], priorities: [], statuses: [], limits: {} },
  route: { name: 'loading', id: null },
  flash: null,              // { type: 'success' | 'error' | 'info', text } shown once on the next view
  faqs: { items: [], q: '', category: '', loading: false, error: null },
  tickets: { items: [], q: '', category: '', status: '', assignee: '', loading: false, error: null, highlightId: null },
  ticket: { data: null, loading: false, error: null, actionError: null, replyErrors: {}, busy: false, confirmWithdraw: false },
  agents: [],
  newTicket: { errors: {}, message: null, submitting: false },
  auth: { errors: {}, message: null, submitting: false },
};

/** Merge a patch into one slice of state, e.g. setState('faqs', { loading: true }). */
function setState(slice, patch) {
  state[slice] = { ...state[slice], ...patch };
}

const $main = document.getElementById('main');
const $nav = document.getElementById('nav-links');
const $userArea = document.getElementById('user-area');
const $live = document.getElementById('live');

const isAgent = () => state.user?.role === 'agent';
const isStudent = () => state.user?.role === 'student';

function announce(text) {
  $live.textContent = '';
  // Small delay so screen readers notice the change even if the text repeats.
  setTimeout(() => { $live.textContent = text; }, 50);
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

// ---------------------------------------------------------------------------
// Router (hash based: #/faqs, #/tickets, #/tickets/new, #/tickets/12, #/login, #/register)
// ---------------------------------------------------------------------------
function parseRoute(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'home' };
  if (parts[0] === 'faqs' && parts.length === 1) return { name: 'faqs' };
  if (parts[0] === 'login') return { name: 'login' };
  if (parts[0] === 'register') return { name: 'register' };
  if (parts[0] === 'tickets') {
    if (parts.length === 1) return { name: 'tickets' };
    if (parts[1] === 'new') return { name: 'new' };
    if (/^\d+$/.test(parts[1])) return { name: 'ticket', id: Number(parts[1]) };
  }
  return { name: 'notfound' };
}

function route() {
  let r = parseRoute(location.hash);

  // Guards (the server enforces the same rules; these only keep the UI sensible).
  if (r.name === 'home') return go(state.user ? '#/tickets' : '#/faqs');
  if (['tickets', 'ticket', 'new'].includes(r.name) && !state.user) {
    state.flash = { type: 'info', text: 'Please log in to see tickets.' };
    return go('#/login');
  }
  if (r.name === 'new' && !isStudent()) {
    state.flash = { type: 'error', text: 'Only students can submit tickets.' };
    return go('#/tickets');
  }
  if (['login', 'register'].includes(r.name) && state.user) return go('#/tickets');

  state.route = r;
  renderNav();
  const views = { faqs: viewFaqs, tickets: viewTickets, new: viewNewTicket, ticket: viewTicket,
    login: viewLogin, register: viewRegister, notfound: viewNotFound };
  views[r.name]();
  state.flash = null;

  // Move focus to the new page heading so keyboard and screen-reader users land in the right place.
  const heading = $main.querySelector('h1');
  if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
function renderNav() {
  const current = state.route.name;
  const link = (href, label, names) => h('li', {},
    h('a', { href, 'aria-current': names.includes(current) ? 'page' : null }, label));

  const items = [link('#/faqs', 'FAQs', ['faqs'])];
  if (state.user) {
    items.push(link('#/tickets', isAgent() ? 'Ticket queue' : 'My tickets', ['tickets', 'ticket']));
    if (isStudent()) items.push(link('#/tickets/new', 'New ticket', ['new']));
  } else {
    items.push(link('#/login', 'Log in', ['login']), link('#/register', 'Register', ['register']));
  }
  mount($nav, items);

  if (state.user) {
    mount($userArea,
      h('span', { class: 'user-chip' },
        h('span', { class: 'user-name', text: state.user.name }),
        h('span', { class: `role-badge role-${state.user.role}`, text: state.user.role })),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: logout }, 'Log out'));
  } else {
    mount($userArea);
  }
}

function flashBanner() {
  if (!state.flash) return null;
  return h('div', { class: `alert alert-${state.flash.type}`, role: state.flash.type === 'error' ? 'alert' : 'status' },
    state.flash.text);
}

function badge(kind, value) {
  return h('span', { class: `badge badge-${kind} badge-${kind}-${slug(value)}` },
    h('span', { class: 'visually-hidden', text: `${kind}: ` }), value);
}

function selectField({ id, label, name, options, value, allLabel, describedBy }) {
  return h('div', { class: 'field' },
    h('label', { for: id, text: label }),
    h('select', { id, name, 'aria-describedby': describedBy || null },
      allLabel !== undefined ? h('option', { value: '', text: allLabel }) : null,
      options.map((o) => {
        const [val, text] = Array.isArray(o) ? o : [o, o];
        return h('option', { value: val, selected: val === value, text });
      })));
}

/** Show field errors next to inputs (aria-invalid + aria-describedby) and an error summary. */
function applyFieldErrors(form, errors, message, summaryEl) {
  for (const el of form.querySelectorAll('[data-error-for]')) {
    const name = el.dataset.errorFor;
    const msg = errors?.[name];
    el.textContent = msg || '';
    el.hidden = !msg;
    const input = form.querySelector(`[name="${name}"]`);
    if (input) {
      if (msg) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }
  if (!summaryEl) return;
  const fieldMsgs = Object.entries(errors || {}).filter(([k]) => form.querySelector(`[data-error-for="${k}"]`));
  if (!message && fieldMsgs.length === 0) { mount(summaryEl); summaryEl.hidden = true; return; }
  summaryEl.hidden = false;
  mount(summaryEl,
    h('p', { class: 'error-summary-title', text: message || 'Please fix the following:' }),
    fieldMsgs.length ? h('ul', {}, fieldMsgs.map(([k, msg]) =>
      h('li', {}, h('a', { href: `#${form.id}-${k}`, onclick: (e) => { e.preventDefault(); form.querySelector(`[name="${k}"]`)?.focus(); } }, msg)))) : null);
  summaryEl.focus();
}

function errorSlot(name) {
  return h('p', { class: 'field-error', id: `err-${name}`, 'data-error-for': name, hidden: true });
}

// ---------------------------------------------------------------------------
// J1: FAQ browse / search
// ---------------------------------------------------------------------------
function viewFaqs() {
  const f = state.faqs;
  const results = h('div', { id: 'faq-results', class: 'results' });

  const onChange = (form) => {
    setState('faqs', { q: form.q.value, category: form.category.value });
    loadFaqs(results);
  };
  const debounced = debounce(onChange, 300);

  const form = h('form', { class: 'filters', role: 'search', 'aria-label': 'Search FAQs',
    onsubmit: (e) => { e.preventDefault(); onChange(e.currentTarget); } },
    h('div', { class: 'field field-grow' },
      h('label', { for: 'faq-q', text: 'Search FAQs' }),
      h('input', { id: 'faq-q', name: 'q', type: 'search', value: f.q, placeholder: 'e.g. password, Wi-Fi, grade', autocomplete: 'off',
        oninput: (e) => debounced(e.target.form) })),
    selectField({ id: 'faq-category', label: 'Category', name: 'category', options: state.meta.categories, value: f.category, allLabel: 'All categories' }),
    h('div', { class: 'filter-actions' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Search'),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => {
        const fm = e.currentTarget.form; fm.q.value = ''; fm.category.value = ''; onChange(fm); fm.q.focus();
      } }, 'Clear')));
  form.category.addEventListener('change', (e) => onChange(e.target.form));

  mount($main,
    flashBanner(),
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', { text: 'Knowledge base' }),
        h('p', { class: 'lead', text: 'Find answers to common questions before opening a ticket.' })),
      isStudent() ? h('a', { class: 'btn btn-primary', href: '#/tickets/new' }, 'Submit a ticket') : null),
    form,
    results);
  loadFaqs(results);
}

async function loadFaqs(container) {
  setState('faqs', { loading: true, error: null });
  renderFaqResults(container);
  try {
    const data = await api.faqs({ q: state.faqs.q, category: state.faqs.category });
    setState('faqs', { items: data.faqs, loading: false });
  } catch (err) {
    setState('faqs', { items: [], loading: false, error: err.message });
  }
  renderFaqResults(container);
}

function renderFaqResults(container) {
  const f = state.faqs;
  if (f.loading && f.items.length === 0) return mount(container, h('p', { class: 'muted', text: 'Loading FAQs…' }));
  if (f.error) return mount(container, h('div', { class: 'alert alert-error', role: 'alert', text: f.error }));
  const countText = `${f.items.length} ${f.items.length === 1 ? 'answer' : 'answers'} found`;
  announce(countText);
  mount(container,
    h('p', { class: 'result-count', text: countText }),
    f.items.length === 0
      ? h('div', { class: 'empty' },
          h('p', { text: 'No FAQ entries match your search.' }),
          isStudent() ? h('p', {}, 'Still stuck? ', h('a', { href: '#/tickets/new' }, 'Submit a ticket'), '.') : null)
      : h('ul', { class: 'faq-list' }, f.items.map((faq) =>
          h('li', {},
            h('details', { class: 'faq card' },
              h('summary', {},
                h('span', { class: 'faq-q', text: faq.question }),
                badge('category', faq.category)),
              h('p', { class: 'faq-a', text: faq.answer }))))));
}

// ---------------------------------------------------------------------------
// J1: Ticket list (students: own tickets; agents: full queue)
// ---------------------------------------------------------------------------
function viewTickets() {
  const t = state.tickets;
  const results = h('div', { id: 'ticket-results', class: 'results' });

  const onChange = (form) => {
    setState('tickets', {
      q: form.q.value, category: form.category.value, status: form.status.value,
      assignee: form.assignee ? form.assignee.value : '', highlightId: null,
    });
    loadTickets(results);
  };
  const debounced = debounce(onChange, 300);

  const form = h('form', { class: 'filters', role: 'search', 'aria-label': 'Filter tickets',
    onsubmit: (e) => { e.preventDefault(); onChange(e.currentTarget); } },
    h('div', { class: 'field field-grow' },
      h('label', { for: 'tk-q', text: 'Search tickets' }),
      h('input', { id: 'tk-q', name: 'q', type: 'search', value: t.q, placeholder: 'Title or description', autocomplete: 'off',
        oninput: (e) => debounced(e.target.form) })),
    selectField({ id: 'tk-category', label: 'Category', name: 'category', options: state.meta.categories, value: t.category, allLabel: 'All categories' }),
    selectField({ id: 'tk-status', label: 'Status', name: 'status', options: state.meta.statuses, value: t.status, allLabel: 'All statuses' }),
    isAgent() ? selectField({ id: 'tk-assignee', label: 'Assignee', name: 'assignee',
      options: [['me', 'Assigned to me'], ['unassigned', 'Unassigned']], value: t.assignee, allLabel: 'Anyone' }) : null,
    h('div', { class: 'filter-actions' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Apply'),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => {
        const fm = e.currentTarget.form; fm.reset();
        for (const el of fm.elements) if (el.name) el.value = '';
        onChange(fm); fm.q.focus();
      } }, 'Clear')));
  for (const sel of form.querySelectorAll('select')) sel.addEventListener('change', (e) => onChange(e.target.form));

  mount($main,
    flashBanner(),
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', { text: isAgent() ? 'Ticket queue' : 'My tickets' }),
        h('p', { class: 'lead', text: isAgent()
          ? 'All student tickets. Open one to assign it, reply and move it forward.'
          : 'Follow the progress of the requests you have submitted.' })),
      isStudent() ? h('a', { class: 'btn btn-primary', href: '#/tickets/new' }, 'New ticket') : null),
    form,
    results);
  loadTickets(results);
}

async function loadTickets(container) {
  setState('tickets', { loading: true, error: null });
  renderTicketResults(container);
  const t = state.tickets;
  try {
    const data = await api.tickets({ q: t.q, category: t.category, status: t.status, assignee: t.assignee });
    setState('tickets', { items: data.tickets, loading: false });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('tickets', { items: [], loading: false, error: err.message });
  }
  renderTicketResults(container);
}

function renderTicketResults(container) {
  const t = state.tickets;
  if (t.loading && t.items.length === 0) return mount(container, h('p', { class: 'muted', text: 'Loading tickets…' }));
  if (t.error) return mount(container, h('div', { class: 'alert alert-error', role: 'alert', text: t.error }));
  const countText = `${t.items.length} ${t.items.length === 1 ? 'ticket' : 'tickets'}`;
  mount(container,
    h('p', { class: 'result-count', text: countText }),
    t.items.length === 0
      ? h('div', { class: 'empty' }, h('p', { text: 'No tickets match these filters.' }))
      : h('ul', { class: 'ticket-list' }, t.items.map((tk) =>
          h('li', {},
            h('article', { class: `ticket-card card${tk.id === t.highlightId ? ' is-new' : ''}` },
              h('div', { class: 'ticket-card-head' },
                h('h2', { class: 'ticket-title' },
                  h('a', { href: `#/tickets/${tk.id}` }, h('span', { class: 'ticket-id', text: `#${tk.id}` }), ' ', tk.title)),
                tk.id === t.highlightId ? h('span', { class: 'new-flag', text: 'New' }) : null),
              h('div', { class: 'badges' }, badge('status', tk.status), badge('priority', tk.priority), badge('category', tk.category)),
              h('dl', { class: 'ticket-meta' },
                isAgent() ? [h('dt', { text: 'Student' }), h('dd', { text: tk.student_name })] : null,
                h('dt', { text: 'Assignee' }), h('dd', { text: tk.assignee_name || 'Unassigned' }),
                h('dt', { text: 'Updated' }), h('dd', {}, h('time', { datetime: tk.updated_at, text: formatDate(tk.updated_at) }))))))));
}

// ---------------------------------------------------------------------------
// J2: Submit a ticket (students)
// ---------------------------------------------------------------------------
function viewNewTicket() {
  const L = state.meta.limits;
  setState('newTicket', { errors: {}, message: null, submitting: false });
  const summary = h('div', { class: 'error-summary', role: 'alert', tabindex: '-1', hidden: true });

  const counter = (id, max) => h('span', { class: 'char-count', id: `${id}-count`, 'aria-live': 'off', text: `0 / ${max}` });
  const updateCount = (e, max) => {
    const el = document.getElementById(`${e.target.id}-count`);
    const n = e.target.value.trim().length;
    el.textContent = `${n} / ${max}`;
    el.classList.toggle('over', n > max);
  };

  const form = h('form', { id: 'ticket-form', class: 'card form', novalidate: true, onsubmit: submitTicket },
    h('div', { class: 'field' },
      h('label', { for: 'ticket-form-title' }, 'Title ', h('span', { class: 'req', 'aria-hidden': 'true', text: '*' })),
      h('p', { class: 'hint', id: 'hint-title', text: `${L.TITLE_MIN}–${L.TITLE_MAX} characters. Summarise the problem.` }),
      h('input', { id: 'ticket-form-title', name: 'title', type: 'text', required: true, autocomplete: 'off',
        'aria-describedby': 'hint-title err-title ticket-form-title-count', oninput: (e) => updateCount(e, L.TITLE_MAX) }),
      counter('ticket-form-title', L.TITLE_MAX),
      errorSlot('title')),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' },
        h('label', { for: 'ticket-form-category' }, 'Category ', h('span', { class: 'req', 'aria-hidden': 'true', text: '*' })),
        h('select', { id: 'ticket-form-category', name: 'category', required: true, 'aria-describedby': 'err-category' },
          h('option', { value: '', text: 'Choose a category…' }),
          state.meta.categories.map((c) => h('option', { value: c, text: c }))),
        errorSlot('category')),
      h('fieldset', { class: 'field radio-group', 'aria-describedby': 'err-priority' },
        h('legend', {}, 'Priority ', h('span', { class: 'req', 'aria-hidden': 'true', text: '*' })),
        h('div', { class: 'radios' },
          state.meta.priorities.map((p) => h('label', { class: 'radio' },
            h('input', { type: 'radio', name: 'priority', value: p, checked: p === 'Medium' }), p))),
        errorSlot('priority'))),
    h('div', { class: 'field' },
      h('label', { for: 'ticket-form-description' }, 'Description ', h('span', { class: 'req', 'aria-hidden': 'true', text: '*' })),
      h('p', { class: 'hint', id: 'hint-description', text: `${L.DESCRIPTION_MIN}–${L.DESCRIPTION_MAX} characters. What happened, where, and what you have tried.` }),
      h('textarea', { id: 'ticket-form-description', name: 'description', rows: '7', required: true,
        'aria-describedby': 'hint-description err-description ticket-form-description-count', oninput: (e) => updateCount(e, L.DESCRIPTION_MAX) }),
      counter('ticket-form-description', L.DESCRIPTION_MAX),
      errorSlot('description')),
    h('div', { class: 'form-actions' },
      h('button', { type: 'submit', class: 'btn btn-primary', id: 'ticket-submit' }, 'Submit ticket'),
      h('a', { href: '#/tickets', class: 'btn btn-ghost' }, 'Cancel')));

  mount($main,
    flashBanner(),
    h('div', { class: 'page-head' },
      h('div', {},
        h('h1', { text: 'Submit a support ticket' }),
        h('p', { class: 'lead' }, 'Tip: check the ', h('a', { href: '#/faqs' }, 'FAQs'),
          ` first. You can have up to ${L.MAX_OPEN_TICKETS} open tickets at a time.`))),
    h('div', { class: 'narrow' }, summary, form));
}

async function submitTicket(e) {
  e.preventDefault();
  const form = e.currentTarget;
  if (state.newTicket.submitting) return;
  const summary = $main.querySelector('.error-summary');
  const btn = form.querySelector('#ticket-submit');
  const data = {
    title: form.elements.title.value,
    category: form.category.value,
    priority: form.querySelector('input[name="priority"]:checked')?.value || '',
    description: form.description.value,
  };
  setState('newTicket', { submitting: true });
  btn.disabled = true; btn.textContent = 'Submitting…';
  try {
    const res = await api.createTicket(data);
    setState('newTicket', { submitting: false, errors: {}, message: null });
    // Show the list with the new ticket highlighted and a confirmation.
    setState('tickets', { q: '', category: '', status: '', assignee: '', highlightId: res.id });
    state.flash = { type: 'success', text: `Ticket #${res.id} submitted. Its status is "Open"; we will reply here.` };
    announce(`Ticket ${res.id} submitted.`);
    go('#/tickets');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('newTicket', { submitting: false, errors: err.details || {}, message: err.message });
    applyFieldErrors(form, state.newTicket.errors, state.newTicket.message, summary);
    btn.disabled = false; btn.textContent = 'Submit ticket';
  }
}

// ---------------------------------------------------------------------------
// J1 + J3: Ticket detail (status, history, replies) and agent actions
// ---------------------------------------------------------------------------
async function viewTicket() {
  const id = state.route.id;
  setState('ticket', { data: null, loading: true, error: null, actionError: null, replyErrors: {}, confirmWithdraw: false });
  mount($main, h('h1', { class: 'visually-hidden', text: `Ticket #${id}` }), h('p', { class: 'muted', text: 'Loading ticket…' }));
  try {
    const [data, agents] = await Promise.all([
      api.ticket(id),
      isAgent() ? api.agents().then((r) => r.agents) : Promise.resolve([]),
    ]);
    state.agents = agents;
    setState('ticket', { data, loading: false });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('ticket', { loading: false, error: err });
  }
  if (state.route.name === 'ticket' && state.route.id === id) renderTicket();
}

function renderTicket(focusId) {
  const { data, error, actionError, replyErrors, busy, confirmWithdraw } = state.ticket;
  const back = h('a', { class: 'back-link', href: '#/tickets' }, '← Back to ', isAgent() ? 'queue' : 'my tickets');

  if (error) {
    const msg = error.status === 403 ? 'You do not have access to this ticket.'
      : error.status === 404 ? 'This ticket does not exist.' : error.message;
    mount($main, back, h('h1', { text: 'Ticket unavailable', tabindex: '-1' }), h('div', { class: 'alert alert-error', role: 'alert', text: msg }));
    $main.querySelector('h1').focus();
    return;
  }

  const { ticket: t, history, replies, nextStatus } = data;
  const closed = t.status === 'Closed';

  // Status stepper
  const stepIndex = state.meta.statuses.indexOf(t.status);
  const stepper = h('ol', { class: 'stepper', 'aria-label': 'Ticket progress' },
    state.meta.statuses.map((s, i) => h('li', {
      class: i < stepIndex ? 'done' : i === stepIndex ? 'current' : '',
      'aria-current': i === stepIndex ? 'step' : null,
    }, h('span', { class: 'step-dot', 'aria-hidden': 'true', text: i < stepIndex ? '✓' : String(i + 1) }), h('span', { text: s }))));

  // Conversation
  const conversation = h('section', { class: 'card', 'aria-labelledby': 'conv-h' },
    h('h2', { id: 'conv-h', tabindex: '-1', text: `Replies (${replies.length})` }),
    replies.length === 0
      ? h('p', { class: 'muted', text: 'No replies yet.' })
      : h('ol', { class: 'replies' }, replies.map((r) =>
          h('li', { class: `reply reply-${r.author_role}` },
            h('div', { class: 'reply-head' },
              h('strong', { text: r.author_name }),
              h('span', { class: `role-badge role-${r.author_role}`, text: r.author_role === 'agent' ? 'Support agent' : 'Student' }),
              h('time', { datetime: r.created_at, text: formatDate(r.created_at) })),
            h('p', { class: 'reply-body', text: r.body })))),
    closed
      ? h('p', { class: 'muted', text: 'This ticket is closed. Replies are no longer accepted.' })
      : h('form', { id: 'reply-form', class: 'reply-form', novalidate: true, onsubmit: submitReply },
          h('div', { class: 'field' },
            h('label', { for: 'reply-form-body', text: 'Add a reply' }),
            h('textarea', { id: 'reply-form-body', name: 'body', rows: '4', required: true, 'aria-describedby': 'err-body' }),
            errorSlot('body')),
          h('button', { type: 'submit', class: 'btn btn-primary', disabled: busy }, 'Post reply')));

  // Agent actions (J3). Shown only to agents; the server rejects these calls from students anyway.
  let actions = null;
  if (isAgent()) {
    const agentReplied = replies.some((r) => r.author_role === 'agent');
    actions = h('section', { class: 'card actions', 'aria-labelledby': 'act-h' },
      h('h2', { id: 'act-h', tabindex: '-1', text: 'Agent actions' }),
      h('div', { id: 'action-msg', class: actionError ? 'alert alert-error' : 'visually-hidden', role: 'alert', tabindex: '-1' }, actionError || ''),
      closed ? h('p', { class: 'muted', text: 'Closed tickets cannot be changed.' }) : [
        h('form', { class: 'assign-form', onsubmit: (e) => {
          e.preventDefault();
          const v = e.currentTarget.assignee.value;
          doUpdate({ assignee_id: v ? Number(v) : null }, 'Assignee updated.');
        } },
          selectField({ id: 'assign-select', label: 'Assigned to', name: 'assignee',
            options: state.agents.map((a) => [String(a.id), a.id === state.user.id ? `${a.name} (me)` : a.name]),
            value: t.assignee_id ? String(t.assignee_id) : '', allLabel: 'Unassigned' }),
          h('div', { class: 'btn-row' },
            h('button', { type: 'submit', class: 'btn btn-secondary', disabled: busy }, 'Save assignee'),
            t.assignee_id !== state.user.id
              ? h('button', { type: 'button', class: 'btn btn-secondary', disabled: busy,
                  onclick: () => doUpdate({ assignee_id: state.user.id }, 'Ticket assigned to you.') }, 'Assign to me')
              : null)),
        h('div', { class: 'status-action' },
          h('p', {}, 'Current status: ', badge('status', t.status)),
          nextStatus ? h('button', { type: 'button', class: 'btn btn-primary', id: 'advance-btn', disabled: busy,
            onclick: () => doUpdate({ status: nextStatus }, `Status changed to ${nextStatus}.`) }, `Move to "${nextStatus}"`) : null,
          h('p', { class: 'hint', text: 'Status moves one step at a time: Open → In Progress → Resolved → Closed.' }),
          nextStatus === 'Closed' && !agentReplied
            ? h('p', { class: 'hint warn', text: 'An agent reply is required before this ticket can be closed.' }) : null),
      ]);
  }

  // Student withdraw (Delete). Offered only to the owner while the ticket is Open; the server enforces the same rule.
  if (isStudent() && t.student_id === state.user.id && t.status === 'Open') {
    actions = h('section', { class: 'card actions', 'aria-labelledby': 'act-h' },
      h('h2', { id: 'act-h', tabindex: '-1', text: 'Withdraw ticket' }),
      h('div', { id: 'action-msg', class: actionError ? 'alert alert-error' : 'visually-hidden', role: 'alert', tabindex: '-1' }, actionError || ''),
      confirmWithdraw
        ? h('div', { class: 'confirm-box', role: 'group', 'aria-labelledby': 'confirm-q' },
            h('p', { id: 'confirm-q', tabindex: '-1' }, h('strong', { text: 'Withdraw this ticket?' }),
              ' It will be deleted with its replies and history. This cannot be undone.'),
            h('div', { class: 'btn-row' },
              h('button', { type: 'button', class: 'btn btn-danger', id: 'withdraw-yes', disabled: busy, onclick: withdrawTicket },
                busy ? 'Withdrawing…' : 'Yes, withdraw'),
              h('button', { type: 'button', class: 'btn btn-ghost', disabled: busy,
                onclick: () => { setState('ticket', { confirmWithdraw: false }); renderTicket('withdraw-btn'); } }, 'Cancel')))
        : [
            h('p', { class: 'hint', text: 'Solved it yourself or opened it by mistake? You can withdraw a ticket while it is still Open.' }),
            h('button', { type: 'button', class: 'btn btn-danger-outline', id: 'withdraw-btn',
              onclick: () => { setState('ticket', { confirmWithdraw: true, actionError: null }); renderTicket('confirm-q'); } },
              'Withdraw ticket'),
          ]);
  }

  const historyEl = h('section', { class: 'card', 'aria-labelledby': 'hist-h' },
    h('h2', { id: 'hist-h', text: 'Status history' }),
    h('ol', { class: 'history' }, history.map((e) =>
      h('li', {},
        h('span', { class: 'history-change' },
          e.from_status ? [badge('status', e.from_status), h('span', { 'aria-hidden': 'true', text: ' → ' }), h('span', { class: 'visually-hidden', text: ' to ' })] : 'Created as ',
          badge('status', e.to_status)),
        h('span', { class: 'history-meta' }, 'by ', e.changed_by_name, ' · ', h('time', { datetime: e.changed_at, text: formatDate(e.changed_at) }))))));

  mount($main,
    back,
    h('div', { class: 'ticket-header' },
      h('h1', { tabindex: '-1' }, h('span', { class: 'ticket-id', text: `#${t.id}` }), ' ', t.title),
      h('div', { class: 'badges' }, badge('status', t.status), badge('priority', t.priority), badge('category', t.category))),
    stepper,
    h('div', { class: 'detail-grid' },
      h('div', { class: 'detail-main' },
        h('section', { class: 'card', 'aria-labelledby': 'desc-h' },
          h('h2', { id: 'desc-h', text: 'Description' }),
          h('p', { class: 'description', text: t.description }),
          h('dl', { class: 'detail-meta' },
            h('dt', { text: 'Student' }), h('dd', { text: t.student_name }),
            h('dt', { text: 'Assignee' }), h('dd', { text: t.assignee_name || 'Unassigned' }),
            h('dt', { text: 'Created' }), h('dd', {}, h('time', { datetime: t.created_at, text: formatDate(t.created_at) })),
            h('dt', { text: 'Last updated' }), h('dd', {}, h('time', { datetime: t.updated_at, text: formatDate(t.updated_at) })))),
        conversation),
      h('aside', { class: 'detail-side', 'aria-label': 'Ticket status and actions' }, actions, historyEl)));

  const replyForm = $main.querySelector('#reply-form');
  if (replyForm && Object.keys(replyErrors).length) applyFieldErrors(replyForm, replyErrors);
  if (focusId) document.getElementById(focusId)?.focus();
  else $main.querySelector('h1')?.focus({ preventScroll: true });
}

async function doUpdate(patch, successText) {
  const id = state.ticket.data.ticket.id;
  setState('ticket', { busy: true, actionError: null });
  try {
    const data = await api.updateTicket(id, patch);
    setState('ticket', { data, busy: false });
    announce(successText);
    renderTicket('act-h');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('ticket', { busy: false, actionError: err.message });
    renderTicket('action-msg');
  }
}

async function withdrawTicket() {
  const id = state.ticket.data.ticket.id;
  setState('ticket', { busy: true, actionError: null });
  renderTicket('withdraw-yes');
  try {
    await api.withdrawTicket(id);
    setState('ticket', { data: null, busy: false, confirmWithdraw: false });
    setState('tickets', { highlightId: null });
    state.flash = { type: 'success', text: `Ticket #${id} was withdrawn and deleted.` };
    announce(`Ticket ${id} withdrawn.`);
    go('#/tickets');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('ticket', { busy: false, confirmWithdraw: false, actionError: err.message });
    // The ticket may have moved on (e.g. an agent started work): reload it so the page matches the server.
    if (err instanceof ApiError && err.status === 422) {
      try { setState('ticket', { data: await api.ticket(id) }); } catch { /* keep the old data */ }
    }
    renderTicket('action-msg');
  }
}

async function submitReply(e) {
  e.preventDefault();
  const body = e.currentTarget.body.value;
  const id = state.ticket.data.ticket.id;
  setState('ticket', { busy: true, replyErrors: {} });
  try {
    const data = await api.reply(id, body);
    setState('ticket', { data: { ticket: data.ticket, history: data.history, replies: data.replies, nextStatus: data.nextStatus }, busy: false });
    announce('Reply posted.');
    renderTicket('conv-h');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return sessionExpired();
    setState('ticket', { busy: false, replyErrors: Object.keys(err.details || {}).length ? err.details : { body: err.message } });
    renderTicket('reply-form-body');
  }
}

// ---------------------------------------------------------------------------
// Auth views
// ---------------------------------------------------------------------------
function authForm({ id, title, lead, fields, submitLabel, onSubmit, footer }) {
  setState('auth', { errors: {}, message: null, submitting: false });
  const summary = h('div', { class: 'error-summary', role: 'alert', tabindex: '-1', hidden: true });
  const form = h('form', { id, class: 'card form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (state.auth.submitting) return;
    const btn = form.querySelector('button[type="submit"]');
    setState('auth', { submitting: true });
    btn.disabled = true;
    try {
      await onSubmit(form);
    } catch (err) {
      setState('auth', { submitting: false, errors: err.details || {}, message: err.message });
      applyFieldErrors(form, state.auth.errors, state.auth.message, summary);
      btn.disabled = false;
    }
  } },
    fields.map((f) => h('div', { class: 'field' },
      h('label', { for: `${id}-${f.name}`, text: f.label }),
      f.hint ? h('p', { class: 'hint', id: `${id}-${f.name}-hint`, text: f.hint }) : null,
      h('input', { id: `${id}-${f.name}`, name: f.name, type: f.type, autocomplete: f.autocomplete, required: true,
        'aria-describedby': [f.hint ? `${id}-${f.name}-hint` : '', `err-${f.name}`].join(' ').trim() }),
      errorSlot(f.name))),
    h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, submitLabel)),
    footer);
  mount($main, flashBanner(),
    h('div', { class: 'auth-wrap' },
      h('h1', { text: title }), h('p', { class: 'lead', text: lead }), summary, form));
}

function viewLogin() {
  authForm({
    id: 'login-form', title: 'Log in', lead: 'Students and support agents sign in here.', submitLabel: 'Log in',
    fields: [
      { name: 'email', label: 'Email', type: 'email', autocomplete: 'username' },
      { name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' },
    ],
    onSubmit: async (form) => {
      const { user } = await api.login(form.email.value, form.password.value);
      state.user = user;
      state.flash = { type: 'success', text: `Welcome back, ${user.name}.` };
      resetLists();
      go('#/tickets');
    },
    footer: h('p', { class: 'form-footer' }, 'New student? ', h('a', { href: '#/register' }, 'Create an account')),
  });
}

function viewRegister() {
  const L = state.meta.limits;
  authForm({
    id: 'register-form', title: 'Create a student account', lead: 'Support agent accounts are created by the help desk.',
    submitLabel: 'Create account',
    fields: [
      { name: 'name', label: 'Full name', type: 'text', autocomplete: 'name' },
      { name: 'email', label: 'University email', type: 'email', autocomplete: 'email' },
      { name: 'password', label: 'Password', type: 'password', autocomplete: 'new-password', hint: `At least ${L.PASSWORD_MIN} characters.` },
    ],
    onSubmit: async (form) => {
      const { user } = await api.register(form.elements.name.value, form.email.value, form.password.value);
      state.user = user;
      state.flash = { type: 'success', text: `Account created. Welcome, ${user.name}!` };
      resetLists();
      go('#/tickets');
    },
    footer: h('p', { class: 'form-footer' }, 'Already registered? ', h('a', { href: '#/login' }, 'Log in')),
  });
}

function viewNotFound() {
  mount($main, h('h1', { text: 'Page not found' }), h('p', {}, h('a', { href: '#/faqs' }, 'Go to the FAQs')));
}

function resetLists() {
  setState('tickets', { items: [], q: '', category: '', status: '', assignee: '', highlightId: null });
}

async function logout() {
  try { await api.logout(); } catch { /* already logged out */ }
  state.user = null;
  resetLists();
  state.flash = { type: 'info', text: 'You have been logged out.' };
  announce('Logged out.');
  go('#/login');
}

function sessionExpired() {
  state.user = null;
  state.flash = { type: 'info', text: 'Your session has ended. Please log in again.' };
  go('#/login');
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
async function init() {
  try {
    const [meta, me] = await Promise.all([api.meta(), api.me()]);
    state.meta = meta;
    state.user = me.user;
  } catch (err) {
    mount($main, h('h1', { text: 'HelpDesk Lite' }), h('div', { class: 'alert alert-error', role: 'alert', text: err.message }));
    return;
  }
  window.addEventListener('hashchange', route);
  route();
}

init();
