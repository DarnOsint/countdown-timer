(function () {
    'use strict';

    const STORAGE_KEY = 'countdown_timers';
    const elements = {
        nameInput: document.getElementById('event-name'),
        dateInput: document.getElementById('event-date'),
        addBtn: document.getElementById('add-btn'),
        grid: document.getElementById('countdowns'),
        emptyState: document.getElementById('empty-state'),
        alarmOverlay: document.getElementById('alarm-overlay'),
        alarmTitle: document.getElementById('alarm-title'),
        alarmEventName: document.getElementById('alarm-event-name'),
        alarmDismiss: document.getElementById('alarm-dismiss')
    };

    let countdowns = [];
    let tickInterval = null;
    let alarmAudioCtx = null;
    let alarmOscillator = null;

    // --- Storage ---
    function loadCountdowns() {
        try {
            const data = localStorage.getItem(STORAGE_KEY);
            countdowns = data ? JSON.parse(data) : [];
        } catch {
            countdowns = [];
        }
    }

    function saveCountdowns() {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(countdowns));
    }

    // --- Helpers ---
    function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function formatDate(iso) {
        const d = new Date(iso);
        return d.toLocaleString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function getTimeDiff(targetISO) {
        const now = Date.now();
        const target = new Date(targetISO).getTime();
        const diff = target - now;

        if (diff <= 0) {
            return { days: 0, hours: 0, minutes: 0, seconds: 0, total: 0 };
        }

        return {
            days: Math.floor(diff / (1000 * 60 * 60 * 24)),
            hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
            minutes: Math.floor((diff / (1000 * 60)) % 60),
            seconds: Math.floor((diff / 1000) % 60),
            total: diff
        };
    }

    function padNum(n) {
        return String(n).padStart(2, '0');
    }

    // --- Share Link ---
    function buildShareLink(cd) {
        const params = new URLSearchParams({
            name: cd.name,
            date: cd.target
        });
        return window.location.origin + window.location.pathname + '?' + params.toString();
    }

    function parseShareParams() {
        const params = new URLSearchParams(window.location.search);
        const name = params.get('name');
        const date = params.get('date');
        if (name && date && !isNaN(new Date(date).getTime())) {
            const exists = countdowns.some(c => c.name === name && c.target === date);
            if (!exists) {
                addCountdown(name, date);
                showToast('Countdown added from shared link!');
            }
            window.history.replaceState({}, '', window.location.pathname);
        }
    }

    // --- Audio Alarm ---
    function startAlarmSound() {
        try {
            alarmAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const gainNode = alarmAudioCtx.createGain();
            gainNode.gain.value = 0.15;
            gainNode.connect(alarmAudioCtx.destination);

            alarmOscillator = alarmAudioCtx.createOscillator();
            alarmOscillator.type = 'sine';
            alarmOscillator.frequency.value = 880;
            alarmOscillator.connect(gainNode);

            // Pulsing effect
            const now = alarmAudioCtx.currentTime;
            for (let i = 0; i < 20; i++) {
                alarmOscillator.frequency.setValueAtTime(880, now + i * 0.4);
                alarmOscillator.frequency.setValueAtTime(660, now + i * 0.4 + 0.2);
            }

            alarmOscillator.start();
            alarmOscillator.stop(now + 8);
        } catch {
            // Audio not supported
        }
    }

    function stopAlarmSound() {
        try {
            if (alarmOscillator) {
                alarmOscillator.stop();
                alarmOscillator = null;
            }
            if (alarmAudioCtx) {
                alarmAudioCtx.close();
                alarmAudioCtx = null;
            }
        } catch {
            // Ignore
        }
    }

    // --- Toast ---
    function showToast(message) {
        const existing = document.querySelector('.toast');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.textContent = message;
        document.body.appendChild(toast);

        requestAnimationFrame(() => {
            toast.classList.add('show');
        });

        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, 2500);
    }

    // --- Render ---
    function renderAll() {
        elements.grid.innerHTML = '';

        if (countdowns.length === 0) {
            elements.emptyState.classList.remove('hidden');
            return;
        }

        elements.emptyState.classList.add('hidden');

        // Sort: active first (soonest first), then finished
        const sorted = [...countdowns].sort((a, b) => {
            const da = getTimeDiff(a.target).total;
            const db = getTimeDiff(b.target).total;
            if (da === 0 && db === 0) return new Date(b.target) - new Date(a.target);
            if (da === 0) return 1;
            if (db === 0) return -1;
            return da - db;
        });

        sorted.forEach(cd => {
            const diff = getTimeDiff(cd.target);
            const finished = diff.total <= 0;

            const card = document.createElement('div');
            card.className = 'countdown-card' + (finished ? ' countdown-finished' : '');
            card.dataset.id = cd.id;

            if (finished && !cd.alarmShown) {
                card.classList.add('alarm-active');
            }

            card.innerHTML = `
                <div class="countdown-header">
                    <div>
                        <div class="countdown-name">${escapeHtml(cd.name)}</div>
                        <div class="countdown-target">${formatDate(cd.target)}</div>
                    </div>
                    <div class="countdown-actions">
                        <button class="btn-share" title="Copy share link" data-id="${cd.id}">&#128279;</button>
                        <button class="btn-delete" title="Delete" data-id="${cd.id}">&times;</button>
                    </div>
                </div>
                <div class="countdown-display">
                    <div class="time-block">
                        <div class="time-value" data-unit="days">${padNum(diff.days)}</div>
                        <div class="time-label">Days</div>
                    </div>
                    <div class="time-block">
                        <div class="time-value" data-unit="hours">${padNum(diff.hours)}</div>
                        <div class="time-label">Hours</div>
                    </div>
                    <div class="time-block">
                        <div class="time-value" data-unit="minutes">${padNum(diff.minutes)}</div>
                        <div class="time-label">Minutes</div>
                    </div>
                    <div class="time-block">
                        <div class="time-value" data-unit="seconds">${padNum(diff.seconds)}</div>
                        <div class="time-label">Seconds</div>
                    </div>
                </div>
                ${!finished ? `<div class="countdown-progress"><div class="countdown-progress-bar" style="width: ${calcProgress(cd)}%"></div></div>` : ''}
            `;

            elements.grid.appendChild(card);
        });
    }

    function calcProgress(cd) {
        const created = new Date(cd.created).getTime();
        const target = new Date(cd.target).getTime();
        const now = Date.now();
        const total = target - created;
        if (total <= 0) return 100;
        const elapsed = now - created;
        return Math.min(100, Math.max(0, (elapsed / total) * 100));
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // --- Tick (update numbers in place) ---
    function tick() {
        countdowns.forEach(cd => {
            const card = elements.grid.querySelector(`[data-id="${cd.id}"]`);
            if (!card) return;

            const diff = getTimeDiff(cd.target);
            const finished = diff.total <= 0;

            const units = ['days', 'hours', 'minutes', 'seconds'];
            units.forEach(unit => {
                const el = card.querySelector(`[data-unit="${unit}"]`);
                if (!el) return;
                const newVal = padNum(diff[unit]);
                if (el.textContent !== newVal) {
                    el.textContent = newVal;
                    el.classList.add('tick');
                    setTimeout(() => el.classList.remove('tick'), 150);
                }
            });

            // Progress bar
            const bar = card.querySelector('.countdown-progress-bar');
            if (bar) {
                bar.style.width = calcProgress(cd) + '%';
            }

            // Alarm trigger
            if (finished && !cd.alarmShown) {
                cd.alarmShown = true;
                saveCountdowns();
                card.classList.add('alarm-active', 'countdown-finished');

                // Remove progress bar
                const prog = card.querySelector('.countdown-progress');
                if (prog) prog.remove();

                triggerAlarm(cd.name);
            }
        });
    }

    function triggerAlarm(eventName) {
        elements.alarmEventName.textContent = eventName;
        elements.alarmOverlay.classList.remove('hidden');
        startAlarmSound();
    }

    // --- Actions ---
    function addCountdown(name, target) {
        const cd = {
            id: generateId(),
            name: name.trim(),
            target: target,
            created: new Date().toISOString(),
            alarmShown: false
        };
        countdowns.push(cd);
        saveCountdowns();
        renderAll();
    }

    function deleteCountdown(id) {
        countdowns = countdowns.filter(c => c.id !== id);
        saveCountdowns();
        renderAll();
    }

    function handleAdd() {
        const name = elements.nameInput.value.trim();
        const date = elements.dateInput.value;

        if (!name) {
            elements.nameInput.focus();
            showToast('Please enter an event name');
            return;
        }

        if (!date) {
            elements.dateInput.focus();
            showToast('Please pick a date and time');
            return;
        }

        const targetDate = new Date(date);
        if (isNaN(targetDate.getTime())) {
            showToast('Invalid date');
            return;
        }

        addCountdown(name, targetDate.toISOString());
        elements.nameInput.value = '';
        elements.dateInput.value = '';
        elements.nameInput.focus();
        showToast('Countdown added!');
    }

    // --- Events ---
    elements.addBtn.addEventListener('click', handleAdd);

    elements.nameInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') handleAdd();
    });

    elements.grid.addEventListener('click', function (e) {
        const deleteBtn = e.target.closest('.btn-delete');
        if (deleteBtn) {
            deleteCountdown(deleteBtn.dataset.id);
            return;
        }

        const shareBtn = e.target.closest('.btn-share');
        if (shareBtn) {
            const cd = countdowns.find(c => c.id === shareBtn.dataset.id);
            if (cd) {
                const link = buildShareLink(cd);
                navigator.clipboard.writeText(link).then(() => {
                    showToast('Share link copied!');
                }).catch(() => {
                    // Fallback
                    const input = document.createElement('input');
                    input.value = link;
                    document.body.appendChild(input);
                    input.select();
                    document.execCommand('copy');
                    input.remove();
                    showToast('Share link copied!');
                });
            }
        }
    });

    elements.alarmDismiss.addEventListener('click', function () {
        elements.alarmOverlay.classList.add('hidden');
        stopAlarmSound();

        // Remove alarm-active class from all cards
        document.querySelectorAll('.alarm-active').forEach(card => {
            card.classList.remove('alarm-active');
        });
    });

    // --- Init ---
    function init() {
        // Set min date to now
        const now = new Date();
        const offset = now.getTimezoneOffset();
        const local = new Date(now.getTime() - offset * 60000);
        elements.dateInput.min = local.toISOString().slice(0, 16);

        loadCountdowns();
        parseShareParams();
        renderAll();

        tickInterval = setInterval(tick, 1000);
    }

    init();
})();
