import { useCallback, useEffect, useState } from 'react';
import { API_BASE } from '../api';

const DOMAIN_LABELS = {
  career: 'Career', calendar: 'Calendar', tasks: 'Tasks', finances: 'Finances',
  health: 'Health', learning: 'Learning', habits: 'Habits', notes: 'Notes',
};

const APPROVE_STEP = "On Athena's approval page, choose what it can access, enter your admin password, and approve.";

const PROVIDERS = [
  { id: 'claude', label: 'Claude', steps: [
    'In Claude, open Customize, then Connectors, and choose Add custom connector.',
    'Paste the server URL and leave the OAuth fields empty.',
    APPROVE_STEP,
  ] },
  { id: 'chatgpt', label: 'ChatGPT', steps: [
    'Open chatgpt.com/plugins, press the plus button, and choose Add custom MCP server.',
    'Paste the server URL and set authentication to OAuth.',
    APPROVE_STEP,
  ] },
  { id: 'gemini', label: 'Gemini', steps: [
    'In the Gemini web app, open Settings, then Connected Apps, and add a custom app.',
    'Paste the server URL.',
    APPROVE_STEP,
  ] },
  { id: 'other', label: 'Other', steps: [
    'Add a remote (streamable HTTP) MCP server in your agent and paste the server URL.',
    `If it supports OAuth, sign in when asked. ${APPROVE_STEP}`,
    'If it needs a token instead, create one below and send it as "Authorization: Bearer <token>".',
  ] },
];

const request = async (path, method = 'GET', body) => {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Request failed');
  return data;
};

// The database stores UTC as "YYYY-MM-DD HH:MM:SS".
const formatDate = (value) => new Date(`${value.replace(' ', 'T')}Z`)
  .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const summarize = (scopes, domains) => {
  const names = (list) => (list.length === domains.length ? 'everything' : list.map(d => DOMAIN_LABELS[d] || d).join(', '));
  const read = domains.filter(d => scopes.includes(d));
  const write = domains.filter(d => scopes.includes(`${d}:write`));
  return [read.length && `Reads ${names(read)}`, write.length && `Changes ${names(write)}`].filter(Boolean).join('. ');
};

function CopyField({ id, label, value, showToast }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      showToast('Copied.', 'success');
    } catch {
      // The clipboard is unavailable over plain HTTP: select the text instead.
      document.getElementById(id)?.select();
      showToast('Selected. Copy it with your keyboard or the text menu.', 'info');
    }
  };
  return (
    <div>
      <label className="form-label" htmlFor={id}>{label}</label>
      <div className="agent-copy">
        <input id={id} className="form-input" readOnly value={value} onFocus={e => e.target.select()} />
        <button type="button" className="btn-secondary" onClick={copy}>Copy</button>
      </div>
    </div>
  );
}

function ScopePicker({ domains, scopes, onChange }) {
  const toggle = (scope) => onChange(scopes.includes(scope) ? scopes.filter(s => s !== scope) : [...scopes, scope]);
  return (
    <table className="agent-scopes">
      <thead>
        <tr><th scope="col">Area</th><th scope="col">Read</th><th scope="col">Change</th></tr>
      </thead>
      <tbody>
        {domains.map(domain => {
          const name = DOMAIN_LABELS[domain] || domain;
          return (
            <tr key={domain}>
              <th scope="row">{name}</th>
              {[[domain, 'Read'], [`${domain}:write`, 'Change']].map(([scope, verb]) => (
                <td key={scope}>
                  <label>
                    <input type="checkbox" aria-label={`${verb} ${name}`} checked={scopes.includes(scope)} onChange={() => toggle(scope)} />
                  </label>
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AgentRow({ agent, domains, onChanged, showToast }) {
  const [draft, setDraft] = useState(null); // scopes being edited
  const [busy, setBusy] = useState(false);
  const path = `/agents/${agent.kind}/${agent.id}`;

  const run = async (method, body, message) => {
    setBusy(true);
    try {
      await request(path, method, body);
      setDraft(null);
      showToast(message, 'success');
      await onChanged();
    } catch (e) {
      showToast(`Couldn't update ${agent.name}: ${e.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!confirm(`Remove ${agent.name}? It loses access to Athena right away. This can't be undone, but you can connect it again.`)) return;
    run('DELETE', undefined, `${agent.name} no longer has access.`);
  };

  return (
    <li className="agent-row">
      <div className="agent-row-head">
        <span className="agent-name">{agent.name}</span>
        <div className="agent-row-actions">
          <button type="button" className="btn-secondary" aria-label={`Edit access for ${agent.name}`}
            aria-expanded={draft !== null} disabled={busy} onClick={() => setDraft(draft ? null : agent.scopes)}>
            {draft ? 'Cancel' : 'Edit access'}
          </button>
          <button type="button" className="btn-danger" aria-label={`Remove ${agent.name}`} disabled={busy} onClick={remove}>Remove</button>
        </div>
      </div>
      <p className="settings-hint">
        {agent.kind === 'token' ? 'Token created' : 'Connected'} {formatDate(agent.created_at)},{' '}
        {agent.last_used_at ? `last used ${formatDate(agent.last_used_at)}` : 'never used'}
      </p>
      {draft ? (
        <>
          <ScopePicker domains={domains} scopes={draft} onChange={setDraft} />
          <div className="settings-actions">
            <button type="button" className="btn-primary" disabled={busy || draft.length === 0}
              onClick={() => run('PUT', { scopes: draft }, `Access updated for ${agent.name}.`)}>
              Save access
            </button>
          </div>
        </>
      ) : (
        <p className="agent-summary">{summarize(agent.scopes, domains)}</p>
      )}
    </li>
  );
}

function TokenForm({ domains, onChanged, showToast }) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState([]);
  const [token, setToken] = useState(null);
  const [busy, setBusy] = useState(false);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await request('/agents', 'POST', { name, scopes });
      setToken(res.token);
      await onChanged();
    } catch (err) {
      showToast(`Couldn't create the token: ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (token) {
    return (
      <div>
        <CopyField id="agent-token" label={`Token for ${name.trim()}`} value={token} showToast={showToast} />
        <p className="settings-hint">Copy it now. It won't be shown again.</p>
      </div>
    );
  }
  return (
    <form onSubmit={create}>
      <label className="form-label" htmlFor="agent-token-name">Agent name</label>
      <input id="agent-token-name" className="form-input" maxLength={60} required autoComplete="off"
        value={name} onChange={e => setName(e.target.value)} />
      <ScopePicker domains={domains} scopes={scopes} onChange={setScopes} />
      <div className="settings-actions">
        <button type="submit" className="btn-primary" disabled={busy || !name.trim() || scopes.length === 0}>Create token</button>
      </div>
    </form>
  );
}

function AgentAccess({ showToast }) {
  const [data, setData] = useState(null); // { mcp_url, domains, agents }
  const [failed, setFailed] = useState(false);
  const [provider, setProvider] = useState(null); // PROVIDERS id while the connect panel is open

  const load = useCallback(() => request('/agents')
    .then(res => { setData(res); setFailed(false); })
    .catch(() => setFailed(true)), []);

  // Approval happens in another tab, so refresh when the user comes back.
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const selected = PROVIDERS.find(p => p.id === provider);

  return (
    <section className="settings-section" aria-labelledby="settings-agents">
      <h3 id="settings-agents" className="settings-section-title">Agents</h3>
      {failed && !data && <p className="settings-hint" role="alert">Couldn't load agents. Check the API connection below.</p>}
      {data && (
        <>
          {data.agents.length === 0
            ? <p className="settings-hint">No agents have access to Athena.</p>
            : (
              <ul className="agent-list">
                {data.agents.map(agent => (
                  <AgentRow key={`${agent.kind}-${agent.id}`} agent={agent} domains={data.domains} onChanged={load} showToast={showToast} />
                ))}
              </ul>
            )}
          <button type="button" className="btn-secondary settings-row-btn" aria-expanded={!!selected}
            onClick={() => setProvider(selected ? null : 'claude')}>
            <span className="material-symbols-outlined" aria-hidden="true">{selected ? 'close' : 'add'}</span>
            {selected ? 'Close' : 'Connect an agent'}
          </button>
          {selected && (
            <div className="agent-connect">
              <div className="mobile-segmented-control" role="radiogroup" aria-label="Agent to connect">
                {PROVIDERS.map(p => (
                  <button key={p.id} type="button" role="radio" aria-checked={p.id === provider}
                    className={`mobile-segmented-btn ${p.id === provider ? 'active' : ''}`} onClick={() => setProvider(p.id)}>
                    {p.label}
                  </button>
                ))}
              </div>
              <CopyField id="agent-mcp-url" label="Server URL" value={data.mcp_url} showToast={showToast} />
              <ol className="agent-steps">
                {selected.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
              {provider === 'other' && <TokenForm domains={data.domains} onChanged={load} showToast={showToast} />}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default AgentAccess;
