/*
 * js/sound.js
 * Sintetizador de audio simple usando Web Audio API.
 * 0kb de assets externos.
 */

class SoundFX {
    constructor() {
        this.audioCtx = null;
        this.enabled = true; // Nuevo: Control para habilitar/deshabilitar sonidos
    }

    // Inicializar el contexto de audio (requiere interacción del usuario primero)
    init() {
        if (!this.audioCtx) {
            try {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (!AudioContext) {
                    console.warn('Web Audio API no soportada en este navegador');
                    return;
                }
                this.audioCtx = new AudioContext();
            } catch (e) {
                console.warn('Error al inicializar el audio:', e);
                // Fallback silencioso: la app seguirá funcionando sin sonido
            }
        }
    }

    playTone(freq = 440, type = 'sine', duration = 0.1) {
        if (!this.enabled || !this.audioCtx) return; // Check if sounds are enabled

        // Crear oscilador (generador de onda)
        const osc = this.audioCtx.createOscillator();
        // Crear ganancia (volumen)
        const gainNode = this.audioCtx.createGain();

        osc.type = type; // 'sine', 'square', 'triangle', 'sawtooth'
        osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);

        // Conectar: Oscilador -> Volumen -> Salida (Parlantes)
        osc.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);

        // Envolvente de volumen (para evitar "clicks" feos al inicio/final)
        gainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.3, this.audioCtx.currentTime + 0.01);
        gainNode.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + duration);

        osc.start();
        osc.stop(this.audioCtx.currentTime + duration);
    }

    // Sonido corto (cambio de segundo o inicio)
    beep() {
        this.init();
        this.playTone(880, 'sine', 0.1); // Agudo corto
    }

    // Sonido de inicio de intervalo (Go!)
    startBeep() {
        this.init();
        this.playTone(1200, 'square', 0.15); // Más fuerte y "chillón"
    }

    // Sonido final (Ciclo completado)
    finishBeep() {
        this.init();
        // Un acorde simple (arpegio rápido)
        this.playTone(523.25, 'triangle', 0.3); // Do
        setTimeout(() => this.playTone(659.25, 'triangle', 0.3), 100); // Mi
        setTimeout(() => this.playTone(783.99, 'triangle', 0.6), 200); // Sol
    }
}

// Exportamos una instancia lista para usar
export const soundManager = new SoundFX();