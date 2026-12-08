import { create } from 'zustand';

// Whether the practice hub (progress, settings, teacher view) is open.
// Kept out of GameState so the game's screen flow is untouched.
interface PracticeUiState {
    isOpen: boolean;
    open: () => void;
    close: () => void;
}

export const usePracticeUiStore = create<PracticeUiState>((set) => ({
    isOpen: false,
    open: () => set({ isOpen: true }),
    close: () => set({ isOpen: false }),
}));
