const form = document.querySelector('#split-form');
const submit = document.querySelector('#submit');
const logs = document.querySelector('#logs');
const progressBar = document.querySelector('#progress-bar');
const progressLabel = document.querySelector('#progress-label');
const progressCount = document.querySelector('#progress-count');
const statusTitle = document.querySelector('#status-title');
const statusBadge = document.querySelector('#status-badge');
let source;

function addLog(message, kind = '') {
  if (logs.querySelector('.empty-log')) logs.innerHTML = '';
  const line = document.createElement('div');
  line.className = `log-line ${kind}`;
  line.textContent = `› ${message}`;
  logs.append(line);
  logs.scrollTop = logs.scrollHeight;
}

function setStatus(title, badge, state = '') {
  statusTitle.textContent = title;
  statusBadge.textContent = badge;
  statusBadge.className = `status-badge ${state}`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (source) source.close();
  logs.innerHTML = '';
  progressBar.style.width = '0%';
  progressLabel.textContent = 'getting things ready...';
  progressCount.textContent = '0 / 0';
  setStatus('working', 'working', 'running');
  submit.disabled = true;

  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const response = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'could not start');

    source = new EventSource(`/api/jobs/${result.id}`);
    source.onmessage = ({ data: raw }) => {
      const event = JSON.parse(raw);
      if (event.type === 'start') {
        progressCount.textContent = `0 / ${event.total}`;
        progressLabel.textContent = 'extracting audio clips';
        addLog(event.message, 'info');
      } else if (event.type === 'progress') {
        const percent = event.total ? (event.current / event.total) * 100 : 0;
        progressBar.style.width = `${percent}%`;
        progressCount.textContent = `${event.current} / ${event.total}`;
        progressLabel.textContent = event.sound || 'splitting...';
        addLog(event.message, 'good');
      } else if (event.type === 'log') {
        addLog(event.message);
      } else if (event.type === 'complete') {
        progressBar.style.width = '100%';
        progressLabel.textContent = event.outputDir;
        progressCount.textContent = `${event.done} / ${event.total}`;
        setStatus('all done!', 'done', 'done');
        addLog(event.message, 'good');
        addLog(`output: ${event.outputDir}`);
        submit.disabled = false;
        source.close();
      } else if (event.type === 'error') {
        setStatus('well, that broke', 'error', 'error');
        addLog(event.message, 'bad');
        progressLabel.textContent = 'could not finish';
        submit.disabled = false;
        source.close();
      }
    };
    source.onerror = () => {
      if (submit.disabled && source.readyState === EventSource.CLOSED) {
        setStatus('lost the connection.', 'error', 'error');
        addLog('lost connection to the local server. check the terminal for details.', 'bad');
        submit.disabled = false;
      }
    };
  } catch (error) {
    setStatus('could not start the job.', 'error', 'error');
    addLog(error.message, 'bad');
    submit.disabled = false;
  }
});
