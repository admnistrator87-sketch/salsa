// Инициализация дашборда
let haccpDocuments = [];

const fallbackStats = {
    documents: 127,
    compliance: 98,
    critical: 3,
    improvement: "+12%"
};

const fallbackTemperature = {
    labels: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
    data: [4.2, 3.8, 4.1, 5.0, 3.9, 4.3, 4.0],
    label: "Температура (°C)"
};

const fallbackCompliance = {
    labels: ["Соответствует", "Требует внимания"],
    data: [98, 2]
};

const fallbackDocuments = [
    { id: 1, title: "Журнал контроля ККТ 01.12.2024", type: "Журналы контроля", date: "01.12.2024", status: "Готов", file: "pdf/kkt-0112.pdf" },
    { id: 2, title: "План HACCP для мясного цеха", type: "Планы HACCP", date: "28.11.2024", status: "Активен", file: "pdf/plan-meat.pdf" },
    { id: 3, title: "Акт аудита пищевого блока", type: "Отчеты аудита", date: "25.11.2024", status: "Одобрен", file: "pdf/audit-food.pdf" },
    { id: 4, title: "Журнал мойки оборудования", type: "Журналы контроля", date: "30.11.2024", status: "Готов", file: "pdf/wash-3011.pdf" },
    { id: 5, title: "Контроль сырья (молоко)", type: "Журналы контроля", date: "29.11.2024", status: "Требует проверки", file: "pdf/milk-2911.pdf" },
    { id: 6, title: "HACCP план кондитерского цеха", type: "Планы HACCP", date: "20.11.2024", status: "Активен", file: "pdf/plan-confectionery.pdf" }
];

document.addEventListener('DOMContentLoaded', async function() {
    const [stats, docs, temp, compliance] = await Promise.all([
        fetchJson(['/api/stats', 'data/stats.json'], fallbackStats),
        fetchJson(['/api/documents', 'data/documents.json'], fallbackDocuments),
        fetchJson(['/api/temperature', 'data/temperature.json'], fallbackTemperature),
        fetchJson(['/api/compliance', 'data/compliance.json'], fallbackCompliance)
    ]);

    haccpDocuments = Array.isArray(docs) ? docs : fallbackDocuments;

    updateStats(stats || fallbackStats);
    initCharts(temp || fallbackTemperature, compliance || fallbackCompliance);
    loadDocuments();
    setupFilters();
});

async function fetchJson(urls, fallback) {
    const list = Array.isArray(urls) ? urls : [urls];

    for (const url of list) {
        try {
            const response = await fetch(url, { cache: 'no-store' });
            if (!response.ok) {
                continue;
            }
            return await response.json();
        } catch (error) {
            // try next url
        }
    }

    return fallback;
}

function updateStats(stats) {
    const docsEl = document.querySelector('[data-stat="documents"]');
    if (docsEl && stats.documents !== undefined) {
        docsEl.textContent = stats.documents;
    }

    const complianceEl = document.querySelector('[data-stat="compliance"]');
    if (complianceEl && stats.compliance !== undefined) {
        const value = typeof stats.compliance === 'number' ? `${stats.compliance}%` : stats.compliance;
        complianceEl.textContent = value;
    }

    const criticalEl = document.querySelector('[data-stat="critical"]');
    if (criticalEl && stats.critical !== undefined) {
        criticalEl.textContent = stats.critical;
    }

    const improvementEl = document.querySelector('[data-stat="improvement"]');
    if (improvementEl && stats.improvement !== undefined) {
        improvementEl.textContent = stats.improvement;
    }
}

// Графики Chart.js
function initCharts(temperature, compliance) {
    if (typeof Chart === 'undefined') {
        return;
    }

    const tempCanvas = document.getElementById('tempChart');
    if (tempCanvas) {
        const tempCtx = tempCanvas.getContext('2d');
        new Chart(tempCtx, {
            type: 'line',
            data: {
                labels: temperature.labels,
                datasets: [{
                    label: temperature.label || 'Температура (°C)',
                    data: temperature.data,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    tension: 0.4,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { display: false } },
                scales: {
                    y: {
                        beginAtZero: false,
                        min: 0,
                        max: 8,
                        ticks: { stepSize: 1 }
                    }
                }
            }
        });
    }

    const compCanvas = document.getElementById('complianceChart');
    if (compCanvas) {
        const compCtx = compCanvas.getContext('2d');
        new Chart(compCtx, {
            type: 'doughnut',
            data: {
                labels: compliance.labels,
                datasets: [{
                    data: compliance.data,
                    backgroundColor: ['#10b981', '#f59e0b']
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { position: 'bottom' } }
            }
        });
    }
}

function loadDocuments(filter = 'Все документы') {
    const container = document.getElementById('docsList');
    if (!container) {
        return;
    }

    const filtered = filter === 'Все документы'
        ? haccpDocuments
        : haccpDocuments.filter(doc => doc.type === filter);

    container.innerHTML = filtered.map(doc => `
        <div class="doc-item" onclick="openDocument(${doc.id})">
            <div class="doc-title">${doc.title}</div>
            <div class="doc-meta">
                <span>${doc.date}</span>
                <span class="status ${doc.status === 'Требует проверки' ? 'warning' : ''}">${doc.status}</span>
            </div>
            <div class="doc-actions">
                <button class="btn-small btn-pdf" onclick="downloadPDF('${doc.file}', event)">PDF</button>
                <button class="btn-small btn-edit" onclick="editDocument(${doc.id}, event)">Редактировать</button>
            </div>
        </div>
    `).join('');
}

function setupFilters() {
    const filter = document.getElementById('docFilter');
    if (!filter) {
        return;
    }
    filter.addEventListener('change', function() {
        loadDocuments(this.value);
    });
}

// Функции действий
function newDocument() {
    alert('🆕 Создание нового документа HACCP\n(Функция в разработке)');
}

function generateReport() {
    showNotification('📄 Отчет формируется...', 'info');
    setTimeout(() => {
        const link = document.createElement('a');
        link.href = 'report-sample.pdf';
        link.download = 'haccp-report-' + new Date().toISOString().slice(0, 10) + '.pdf';
        link.click();
    }, 1500);
}

function exportData() {
    if (!haccpDocuments.length) {
        showNotification('Нет данных для экспорта', 'error');
        return;
    }

    const header = ['ID', 'Название', 'Тип', 'Дата', 'Статус', 'Файл'];
    const rows = haccpDocuments.map(doc => [
        doc.id,
        doc.title,
        doc.type,
        doc.date,
        doc.status,
        doc.file
    ]);

    const csv = [header, ...rows]
        .map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'haccp-documents.csv';
    link.click();
    URL.revokeObjectURL(url);

    showNotification('💾 Данные экспортированы в CSV', 'success');
}

function downloadPDF(filename, event) {
    if (event) {
        event.stopPropagation();
    }
    const link = document.createElement('a');
    link.href = filename;
    link.download = filename.split('/').pop();
    link.click();
}

function openDocument(id) {
    const doc = haccpDocuments.find(item => item.id === id);
    if (doc && doc.file) {
        window.open(doc.file, '_blank');
    }
    showNotification(`📄 Открыт документ #${id}`, 'success');
}

function editDocument(id, event) {
    if (event) {
        event.stopPropagation();
    }
    showNotification(`✏️ Редактирование документа #${id}`, 'info');
}

function logout() {
    if (confirm('Выйти из личного кабинета?')) {
        localStorage.removeItem('haccp_user');
        window.location.href = 'index.html';
    }
}

// Уведомления
function showNotification(message, type = 'success') {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);

    requestAnimationFrame(() => {
        notification.classList.add('show');
    });

    setTimeout(() => {
        notification.classList.remove('show');
        setTimeout(() => notification.remove(), 200);
    }, 2800);
}
