/*
 * js/app.js
 * Lógica principal de la aplicación
 */
import { soundManager } from './sound.js';

// --- CONFIGURACIÓN Y ESTADO ---
// Calculamos la circunferencia dinámicamente basado en el radio del SVG circle
const SVG_RADIUS = 45; // Radio definido en el SVG (líneas 53, 56 de index.html)
const CIRCUMFERENCE = 2 * Math.PI * SVG_RADIUS; // ≈ 282.74

// Definimos un entrenamiento de prueba (Complejo por defecto)
const defaultWorkout = [
    { type: 'warmup', duration: 10, label: 'Calentamiento' },
    { type: 'work', duration: 15, label: 'Trabajo (Ciclo 1)' },
    { type: 'rest', duration: 5, label: 'Descanso' },
    { type: 'work', duration: 15, label: 'Trabajo (Ciclo 2)' },
    { type: 'rest', duration: 5, label: 'Descanso' },
    { type: 'cooldown', duration: 10, label: 'Enfriamiento' }
];

let state = {
    mode: 'interval', // 'interval' | 'stopwatch'
    isRunning: false,
    isPaused: false,
    currentIndex: 0,
    startTime: 0,
    timeRemaining: 0,
    elapsedTime: 0, // Nuevo: para el cronómetro libre
    totalDuration: 0,
    workout: [] // Aquí guardaremos la rutina generada
};

// --- CONSTANTES DE ALMACENAMIENTO ---
const STORAGE_KEY = 'chrono_preferences_v1';
const STATE_KEY = 'chrono_timer_state_v1'; // Nueva clave para el estado del timer

// Configuración por defecto (si el usuario es nuevo)
const defaultSettings = {
    mode: 'interval',
    warmup: 10,
    work: 30,
    rest: 10,
    cycles: 8,
    cooldown: 0,
    soundEnabled: true // Nuevo: Control de sonidos
};

// --- DOM ELEMENTS ---
const elTimeDisplay = document.getElementById('time-display');
const elStepLabel = document.getElementById('label-current-step');
const elNextLabel = document.getElementById('label-next-step');
const elCycleDisplay = document.getElementById('cycle-display');
const elProgressRing = document.querySelector('.progress-ring__indicator');
const btnToggle = document.getElementById('btn-toggle');
const iconToggle = document.getElementById('icon-toggle');
const btnReset = document.getElementById('btn-reset');
const btnSettings = document.getElementById('btn-settings');
const modalSettings = document.getElementById('settings-modal');
const formSettings = document.getElementById('settings-form');
const btnCancel = document.getElementById('btn-cancel');
const selectMode = document.getElementById('mode-select');
const divIntervalSettings = document.getElementById('interval-settings');
const elTotalTime = document.getElementById('total-time');

// Variable para controlar beeps duplicados
let lastBeepSecond = -1;


// --- WEB WORKER ---
// Creamos el worker para el timing preciso
const timerWorker = new Worker('js/worker.js');

// --- HARDWARE APIS ---

let wakeLock = null;

async function toggleWakeLock(shouldLock) {
    // Primero verificamos si el navegador soporta esta maravilla
    if ('wakeLock' in navigator) {
        try {
            if (shouldLock && !wakeLock) {
                wakeLock = await navigator.wakeLock.request('screen');
                console.log('Pantalla bloqueada (Wake Lock activo)');
            } else if (!shouldLock && wakeLock) {
                await wakeLock.release();
                wakeLock = null;
                console.log('Pantalla liberada');
            }
        } catch (err) {
            console.error('Error con Wake Lock:', err);
        }
    }
}

// Re-activar el Wake Lock si el usuario minimiza y vuelve
document.addEventListener('visibilitychange', async () => {
    if (wakeLock !== null && document.visibilityState === 'visible') {
        // Si volvemos a la app y debería estar bloqueada, pedimos el lock de nuevo
        // (El navegador lo suelta automáticamente al minimizar)
        toggleWakeLock(true);
    }
});

function sendNotification(title, body) {
    // 1. ¿Soporta notificaciones?
    if (!("Notification" in window)) return;

    // 2. ¿Tenemos permiso?
    if (Notification.permission === "granted") {
        // 3. ¿El usuario NO está mirando la app? (Solo notificar en background)
        if (document.visibilityState === "hidden") {
            // En Android, vibrará según la configuración del sistema
            new Notification(title, {
                body: body,
                icon: 'assets/icon-192.png', // Mismo icono del manifest
                vibrate: [200, 100, 200] // Patrón de vibración extra
            });
        }
    }
}

// --- LÓGICA CORE ---

function loadStep(index) {
    // Si terminamos todos los pasos
    if (index >= state.workout.length) {
        finishWorkout();
        return;
    }

    const step = state.workout[index];
    state.currentIndex = index;
    state.totalDuration = step.duration;
    state.timeRemaining = step.duration;

    // --- CORRECCIÓN UI ---
    updateUI(state.timeRemaining, state.totalDuration);
    elStepLabel.textContent = step.label;

    // Actualizar el contador de ciclos (Ej: "Paso 3 de 10")
    // OJO: +1 porque los arrays empiezan en 0, pero los humanos contamos desde 1
    if (state.mode === 'interval') {
        elCycleDisplay.textContent = `${index + 1} / ${state.workout.length}`;
    } else {
        elCycleDisplay.textContent = "∞"; // Infinito para modo libre
    }
    // ---------------------

    // Próximo paso
    const nextStep = state.workout[index + 1];
    elNextLabel.textContent = nextStep ? `Siguiente: ${nextStep.label}` : 'Siguiente: Fin';

    // Colores
    document.documentElement.style.setProperty('--primary-color', getStepColor(step.type));
}

function getStepColor(type) {
    switch (type) {
        case 'work': return '#00e676'; // Verde
        case 'rest': return '#ff9100'; // Naranja
        case 'warmup': return '#2979ff'; // Azul
        case 'cooldown': return '#00b0ff'; // Celeste
        default: return '#ffffff';
    }
}

function startTimer() {
    if (state.isRunning) return; // Ya está corriendo

    // Es necesario activar el audio con una interacción de usuario
    soundManager.init();

    // --- NUEVO: Solicitar permisos y bloquear pantalla ---
    toggleWakeLock(true);
    if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission();
    }
    // ----------------------------------------------------

    state.isRunning = true;
    state.isPaused = false;

    // Si venimos de una pausa, ajustamos el startTime
    // Si es nuevo, startTime es ahora.
    state.startTime = Date.now() - (state.totalDuration - state.timeRemaining) * 1000;

    timerWorker.postMessage('START');
    updateToggleButton();
}

function pauseTimer() {
    if (!state.isRunning) return;

    state.isRunning = false;
    state.isPaused = true;

    // --- NUEVO: Liberar pantalla ---
    toggleWakeLock(false);
    // -------------------------------
    timerWorker.postMessage('STOP');
    updateToggleButton();
}

function resetTimer() {
    pauseTimer();
    state.isPaused = false;
    loadStep(0); // Volver al inicio
    updateToggleButton();

    // FIX: Resetear título de la página
    document.title = 'Interval Timer - Chrono';

    // Reset beep counter
    lastBeepSecond = -1;

    // Limpiar estado guardado
    clearTimerState();
}

function finishWorkout() {
    pauseTimer();
    state.isPaused = false;
    state.currentIndex = 0; // Reset para la próxima

    soundManager.finishBeep();
    elStepLabel.textContent = "COMPLETADO";
    elNextLabel.textContent = "Buen trabajo";
    elTimeDisplay.textContent = "00:00";
    elProgressRing.style.strokeDashoffset = 0; // Círculo lleno

    // FIX: Resetear título de la página
    document.title = 'Completado - Interval Timer';

    // --- NUEVO: Notificación final ---
    sendNotification("¡Entrenamiento Terminado!", "Buen trabajo, máquina.");
    // -------------------------------

    // FIX: Resetear al paso inicial para evitar estado inconsistente
    if (state.mode === 'interval') {
        loadStep(0);
    }

    // Limpiar estado guardado al finalizar
    clearTimerState();
}

// Esta función se llama cada vez que el Worker dice "TICK"
function onTick() {
    if (!state.isRunning) return;

    const now = Date.now();

    // --- MODO INTERVALOS (Lógica anterior) ---
    if (state.mode === 'interval') {
        const elapsedStep = (now - state.startTime) / 1000;
        state.timeRemaining = Math.max(0, state.totalDuration - elapsedStep);

        if (state.timeRemaining <= 0) {
            soundManager.startBeep();

            // --- NUEVO: Notificar cambio de ciclo ---
            // Obtenemos el nombre del SIGUIENTE paso para avisar qué toca
            const nextStepIndex = state.currentIndex + 1;
            if (nextStepIndex < state.workout.length) {
                const nextStepLabel = state.workout[nextStepIndex].label;
                sendNotification("Cambio de Intervalo", `Ahora toca: ${nextStepLabel}`);
            }
            // ---------------------------------------- 
            loadStep(state.currentIndex + 1);
            state.startTime = Date.now();
        } else {
            updateUI(state.timeRemaining, state.totalDuration);
            // FIX: Beeps de los últimos 3 segundos (sin duplicados)
            if (state.timeRemaining <= 3.1 && state.timeRemaining > 0.1) {
                const currentSec = Math.floor(state.timeRemaining);
                // Solo hacer beep si es un segundo diferente al anterior
                if (currentSec !== lastBeepSecond && currentSec <= 3) {
                    soundManager.beep();
                    lastBeepSecond = currentSec;
                }
            }
        }

        // Guardar estado en cada tick (solo si está corriendo)
        saveTimerState();
    }
    // --- MODO CRONÓMETRO LIBRE (Nuevo) ---
    else {
        // Delta simple: Tiempo actual - Tiempo inicio
        state.elapsedTime = (now - state.startTime) / 1000;

        // UI: Mostramos el tiempo transcurrido
        updateUI(state.elapsedTime, 60); // Pasamos 60 como "total" solo para la animación del círculo

        // Guardar estado
        saveTimerState();
    }
}

// --- UI UPDATES ---

function updateUI(timeValue, totalTimeRef) {
    const minutes = Math.floor(timeValue / 60);
    const seconds = Math.floor(timeValue % 60);
    const text = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

    elTimeDisplay.textContent = text;
    document.title = `${text} - Chrono`;

    // Animación del círculo
    let offset;
    if (state.mode === 'interval') {
        // Cuenta regresiva: Se vacía
        const fraction = timeValue / totalTimeRef;
        offset = CIRCUMFERENCE - (fraction * CIRCUMFERENCE);
    } else {
        // FIX: Cronómetro libre con animación pulsante tipo "respiración"
        // Usamos una función seno para crear un efecto de pulso lento y sutil
        const pulseSpeed = 0.5; // 0.5 ciclos por segundo = 1 pulsación cada 2 segundos
        const pulseValue = Math.sin(timeValue * pulseSpeed * Math.PI) * 0.3 + 0.5;
        // pulseValue oscila entre 0.2 y 0.8 (más sutil, no llena/vacía completamente)
        offset = CIRCUMFERENCE - (pulseValue * CIRCUMFERENCE);
    }

    elProgressRing.style.strokeDashoffset = offset;
}

function updateToggleButton() {
    if (state.isRunning) {
        iconToggle.textContent = 'pause';
        btnToggle.setAttribute('aria-label', 'Pausar');
        // Opcional: añadir clase para estilo visual activo
        btnToggle.classList.add('active');
    } else {
        iconToggle.textContent = 'play_arrow';
        btnToggle.setAttribute('aria-label', 'Iniciar');
        btnToggle.classList.remove('active');
    }
}

// Abrir modal
btnSettings.addEventListener('click', () => {
    // Aquí podrías cargar los valores actuales al form si quisieras
    modalSettings.showModal();
});

// Cerrar modal (Cancelar)
btnCancel.addEventListener('click', () => {
    modalSettings.close();
});

// Cambiar visibilidad según modo seleccionado
selectMode.addEventListener('change', (e) => {
    if (e.target.value === 'stopwatch') {
        divIntervalSettings.classList.add('hidden');
    } else {
        divIntervalSettings.classList.remove('hidden');
    }
});

// --- PERSISTENCIA ---

function savePreferences(settings) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function loadPreferences(skipReset = false) {
    const saved = localStorage.getItem(STORAGE_KEY);
    let settings = defaultSettings;

    if (saved) {
        try {
            // Mezclamos lo guardado con los defaults por si añadimos campos nuevos a futuro
            settings = { ...defaultSettings, ...JSON.parse(saved) };
        } catch (e) {
            console.error('Error al leer configuración, usando defaults', e);
        }
    }

    // 1. Rellenar el formulario con los valores recuperados
    // Esto es CLAVE para que el usuario vea su configuración guardada
    document.querySelector('[name="mode"]').value = settings.mode;
    document.querySelector('[name="warmup"]').value = settings.warmup;
    document.querySelector('[name="work"]').value = settings.work;
    document.querySelector('[name="rest"]').value = settings.rest;
    document.querySelector('[name="cycles"]').value = settings.cycles;
    document.querySelector('[name="cooldown"]').value = settings.cooldown;
    document.querySelector('[name="soundEnabled"]').checked = settings.soundEnabled !== false; // Default true

    // 2. Disparar visualmente el cambio de modo (ocultar/mostrar inputs)
    // Creamos un evento artificial 'change'
    selectMode.dispatchEvent(new Event('change'));

    // 3. Aplicar la configuración al motor (reutilizamos la lógica del submit)
    applySettingsFromForm(skipReset);
}

// Función que lee el formulario y configura el State
function applySettingsFromForm(skipReset = false) {
    const formData = new FormData(formSettings);
    const mode = formData.get('mode');

    // Objeto con la configuración actual para guardar
    const currentSettings = {
        mode: mode,
        warmup: parseInt(formData.get('warmup') || 0),
        work: parseInt(formData.get('work') || 0),
        rest: parseInt(formData.get('rest') || 0),
        cycles: parseInt(formData.get('cycles') || 1),
        cooldown: parseInt(formData.get('cooldown') || 0),
        soundEnabled: formData.get('soundEnabled') === 'on' // Checkbox
    };

    // Aplicar preferencia de sonido a soundManager
    soundManager.enabled = currentSettings.soundEnabled;

    // Guardar en LocalStorage
    savePreferences(currentSettings);

    // Solo resetear si no estamos recuperando estado
    if (!skipReset) {
        resetTimer();
    }

    state.mode = mode;

    if (mode === 'interval') {
        const newWorkout = [];

        if (currentSettings.warmup > 0)
            newWorkout.push({ type: 'warmup', duration: currentSettings.warmup, label: 'Calentamiento' });

        for (let i = 1; i <= currentSettings.cycles; i++) {
            newWorkout.push({ type: 'work', duration: currentSettings.work, label: `Trabajo ${i}/${currentSettings.cycles}` });
            if (currentSettings.rest > 0 && i < currentSettings.cycles) {
                newWorkout.push({ type: 'rest', duration: currentSettings.rest, label: 'Descanso' });
            }
        }

        if (currentSettings.cooldown > 0)
            newWorkout.push({ type: 'cooldown', duration: currentSettings.cooldown, label: 'Enfriamiento' });

        state.workout = newWorkout;

        // Si el workout está vacío (usuario puso todo a 0), evitar errores
        if (state.workout.length === 0) {
            state.workout = [{ type: 'work', duration: 0, label: 'Vacío' }];
        }

        // Solo cargar paso 0 si no estamos recuperando estado
        if (!skipReset) {
            loadStep(0);
            // FIX: Calcular y mostrar tiempo total del workout
            updateTotalTime(newWorkout);
        }
    } else {
        if (!skipReset) {
            setupStopwatchMode();
        }
    }
}

// Evento Submit simplificado
formSettings.addEventListener('submit', (e) => {
    e.preventDefault();
    applySettingsFromForm();
    modalSettings.close();
});

// --- PRESETS LOGIC ---

const PRESETS_KEY = 'chrono_saved_presets';
const btnPresets = document.getElementById('btn-presets');
const modalPresets = document.getElementById('presets-modal');
const btnClosePresets = document.getElementById('btn-close-presets');
const formSavePreset = document.getElementById('save-preset-form');
const listPresets = document.getElementById('presets-list');

// 1. Abrir Modal y Renderizar Lista
btnPresets.addEventListener('click', () => {
    renderPresetsList();
    modalPresets.showModal();
});

btnClosePresets.addEventListener('click', () => {
    modalPresets.close();
});

// 2. Guardar Nuevo Preset
formSavePreset.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameInput = formSavePreset.querySelector('input[name="presetName"]');
    const name = nameInput.value.trim();

    if (!name) return;

    // Capturamos la configuración ACTUAL del estado/formulario
    // (Podemos leer del LS actual o reconstruir el objeto)
    const currentConfig = JSON.parse(localStorage.getItem(STORAGE_KEY)) || defaultSettings;

    // Objeto Preset
    const newPreset = {
        id: Date.now(), // ID único basado en tiempo
        name: name,
        config: currentConfig
    };

    // Guardar en Array de Presets
    const savedPresets = getSavedPresets();
    savedPresets.push(newPreset);
    localStorage.setItem(PRESETS_KEY, JSON.stringify(savedPresets));

    // Limpiar y recargar
    nameInput.value = '';
    renderPresetsList();
});

// 3. Renderizar la lista (Leer)
function getSavedPresets() {
    const raw = localStorage.getItem(PRESETS_KEY);
    return raw ? JSON.parse(raw) : [];
}

function renderPresetsList() {
    listPresets.innerHTML = '';
    const presets = getSavedPresets();

    if (presets.length === 0) {
        listPresets.innerHTML = '<li style="color:var(--text-secondary); text-align:center;">No hay rutinas guardadas</li>';
        return;
    }

    presets.forEach(preset => {
        const li = document.createElement('li');
        li.className = 'preset-item';

        // Resumen bonito (ej: "30s / 10s x 8")
        let summary = '';
        if (preset.config.mode === 'stopwatch') {
            summary = 'Cronómetro Libre';
        } else {
            summary = `${preset.config.work}s Trabajo / ${preset.config.rest}s Descanso (x${preset.config.cycles})`;
        }

        // FIX: Usar createElement en vez de innerHTML con onclick inline
        const presetInfo = document.createElement('div');
        presetInfo.className = 'preset-info';
        presetInfo.innerHTML = `
            <span class="preset-name">${preset.name}</span>
            <span class="preset-details">${summary}</span>
        `;
        presetInfo.addEventListener('click', () => loadPreset(preset.id));

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn-delete';
        deleteBtn.setAttribute('aria-label', 'Borrar');
        deleteBtn.innerHTML = '<span class="material-symbols-rounded">delete</span>';
        deleteBtn.addEventListener('click', () => deletePreset(preset.id));

        li.appendChild(presetInfo);
        li.appendChild(deleteBtn);
        listPresets.appendChild(li);
    });
}

// 4. Cargar un Preset (Click en la lista)
function loadPreset(id) {
    const presets = getSavedPresets();
    const found = presets.find(p => p.id === id);

    if (found) {
        // Guardamos como config actual
        savePreferences(found.config);
        // Recargamos la app con esa config
        loadPreferences();

        modalPresets.close();
    }
}

// 5. Borrar Preset
function deletePreset(id) {
    if (!confirm('¿Borrar esta rutina?')) return;

    let presets = getSavedPresets();
    presets = presets.filter(p => p.id !== id);
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    renderPresetsList();
}

// FIX: Calcular y mostrar tiempo total del workout
function updateTotalTime(workout) {
    const totalSeconds = workout.reduce((sum, step) => sum + step.duration, 0);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const text = `${minutes}:${seconds.toString().padStart(2, '0')}`;
    elTotalTime.textContent = text;
}

function setupStopwatchMode() {
    elStepLabel.textContent = "Cronómetro Libre";
    elNextLabel.textContent = "Sin límites";
    elTimeDisplay.textContent = "00:00";
    elProgressRing.style.strokeDashoffset = 0; // Lleno
    document.documentElement.style.setProperty('--primary-color', '#ffffff'); // Blanco para stopwatch
    state.elapsedTime = 0;
}

// --- EVENT LISTENERS ---

timerWorker.onmessage = (e) => {
    if (e.data === 'TICK') {
        onTick();
    }
};

btnToggle.addEventListener('click', () => {
    if (state.isRunning) pauseTimer();
    else startTimer();
});

btnReset.addEventListener('click', resetTimer);

// Inicializar con un workout por defecto
// Simular un evento de "Guardar" para generar el array inicial
state.workout = defaultWorkout; // (Asegúrate de mantener la variable defaultWorkout arriba como referencia)

// --- PERSISTENCIA DE ESTADO DEL TIMER ---

function saveTimerState() {
    if (!state.isRunning) return; // Solo guardar si está corriendo

    const savedState = {
        mode: state.mode,
        isRunning: state.isRunning,
        currentIndex: state.currentIndex,
        timeRemaining: state.timeRemaining,
        elapsedTime: state.elapsedTime,
        totalDuration: state.totalDuration,
        workout: state.workout,
        savedAt: Date.now() // Timestamp para validar si es muy viejo
    };

    localStorage.setItem(STATE_KEY, JSON.stringify(savedState));
}

function loadTimerState() {
    const saved = localStorage.getItem(STATE_KEY);
    if (!saved) return false;

    try {
        const savedState = JSON.parse(saved);

        // Validar que no sea demasiado viejo (más de 1 hora)
        const age = Date.now() - savedState.savedAt;
        if (age > 60 * 60 * 1000) {
            clearTimerState();
            return false;
        }

        // Preguntar al usuario si quiere continuar
        if (confirm('¿Recuperar el entrenamiento en progreso?')) {
            // Restaurar estado
            state.mode = savedState.mode;
            state.currentIndex = savedState.currentIndex;
            state.timeRemaining = savedState.timeRemaining;
            state.elapsedTime = savedState.elapsedTime;
            state.totalDuration = savedState.totalDuration;
            state.workout = savedState.workout;
            state.isPaused = true; // Iniciar pausado

            // Cargar UI del paso actual
            if (state.mode === 'interval') {
                const step = state.workout[state.currentIndex];
                elStepLabel.textContent = step.label;
                const nextStep = state.workout[state.currentIndex + 1];
                elNextLabel.textContent = nextStep ? `Siguiente: ${nextStep.label}` : 'Siguiente: Fin';
                elCycleDisplay.textContent = `${state.currentIndex + 1} / ${state.workout.length}`;
                document.documentElement.style.setProperty('--primary-color', getStepColor(step.type));
            } else {
                elStepLabel.textContent = "Cronómetro Libre";
                elNextLabel.textContent = "Sin límites";
            }

            updateUI(state.mode === 'interval' ? state.timeRemaining : state.elapsedTime, state.totalDuration);
            return true;
        } else {
            clearTimerState();
            return false;
        }
    } catch (e) {
        console.error('Error al restaurar estado:', e);
        clearTimerState();
        return false;
    }
}

function clearTimerState() {
    localStorage.removeItem(STATE_KEY);
}

// --- INICIALIZACIÓN ---
// IMPORTANTE: Intentar recuperar estado PRIMERO, antes de loadPreferences
// porque loadPreferences llama a loadStep(0) que sobrescribiría el estado

const stateRecovered = loadTimerState();

// Cargar preferencias (configuración del usuario)
// Si recuperamos estado, pasamos skipReset=true para no sobrescribir
loadPreferences(stateRecovered);

// Solo cargar el paso inicial si NO recuperamos estado
if (!stateRecovered) {
    loadStep(0);
}