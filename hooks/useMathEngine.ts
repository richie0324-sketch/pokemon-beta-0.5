
import { useState, useEffect, useRef } from 'react';
import { MathQuestion, MathTopic, Pokemon, Difficulty } from '../types';
import { generateLocalQuestion, getDifficultyFromRarity } from '../services/localQuestionService';
import { getTypeEffectiveness } from '../constants';
import { audioService } from '../services/audioService';
import { useGameStore } from '../store/useGameStore'; // Added import
import { usePlayerStore } from '../store/usePlayerStore';
import { showToast } from '../store/useToastStore';
import { PracticeStorage } from '../services/practice/practiceStorage';
import { generateSkillQuestion, getSkill } from '../services/practice/skillRegistry';
import { SkillLevel } from '../services/practice/types';

// Basic-skills mode: damage coefficient by adaptive level (matches the Easy..Challenge range)
const LEVEL_COEFF: Record<SkillLevel, number> = { 1: 1.0, 2: 1.1, 3: 1.2, 4: 1.5, 5: 2.0 };

const DIFFICULTY_INDEX: Record<Difficulty, number> = { Easy: 1, Medium: 2, Hard: 3, Challenge: 4 };

// Longest response time kept for one question, so a student who walks away does not skew averages
const MAX_RESPONSE_MS = 120000;

// What the question on screen is, so the answer can be recorded against it
type ItemMeta =
    | { kind: 'basics'; skillId: string; level: SkillLevel }
    | { kind: 'chapter'; topic: string; difficultyIndex: number };

// Coefficient Mapping
const DIFFICULTY_COEFF: Record<Difficulty, number> = {
    'Easy': 1.0,
    'Medium': 1.2,
    'Hard': 1.5,
    'Challenge': 2.0
};

interface UseMathEngineProps {
    playerPokemon: Pokemon;
    enemyPokemon: Pokemon;
    topic: MathTopic;
    isCatchPhase: boolean;
    questionSeed: number; 
    onCorrect: (coefficient: number) => void;
    onIncorrect: () => void;
    onQuestionLoaded?: () => void;
    overrideDifficulty?: Difficulty | null; // NEW
    /** False while the question is on hold (the opponent's turn in a link battle). Default true. */
    canAnswer?: boolean;
}

export const useMathEngine = ({ 
    playerPokemon, 
    enemyPokemon, 
    topic, 
    isCatchPhase,
    questionSeed,
    onCorrect,
    onIncorrect,
    onQuestionLoaded,
    overrideDifficulty,
    canAnswer = true
}: UseMathEngineProps) => {
    
    const [question, setQuestion] = useState<MathQuestion | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedOption, setSelectedOption] = useState<number | null>(null);
    const [feedback, setFeedback] = useState<'correct' | 'incorrect' | null>(null);
    const [effectivenessMsg, setEffectivenessMsg] = useState<string>('');
    const [currentDiff, setCurrentDiff] = useState<number>(1.0);

    const questionHistoryRef = useRef<string[]>([]);
    const itemMetaRef = useRef<ItemMeta | null>(null);
    const shownAtRef = useRef<number>(0);

    // Check Buffs
    const activeBuffs = useGameStore(state => state.activeBuffs);
    const efficiencyActive = activeBuffs['efficiency_v'] && activeBuffs['efficiency_v'] > 0;

    const loadQuestion = () => {
        setLoading(true);
        setFeedback(null);
        setSelectedOption(null);
        setEffectivenessMsg('');
        
        setTimeout(() => {
            let q: MathQuestion;
            let attempts = 0;
            const MAX_RETRIES = 10;

            if (PracticeStorage.getSettings().mode === 'basics') {
                // Basic skills: the adaptive engine chooses the skill and level
                const item = PracticeStorage.nextBasicsItem(usePlayerStore.getState().trainerId);
                setCurrentDiff(LEVEL_COEFF[item.level]);
                itemMetaRef.current = { kind: 'basics', skillId: item.skillId, level: item.level };

                do {
                    q = generateSkillQuestion(item.skillId, item.level);
                    attempts++;
                } while (
                    questionHistoryRef.current.includes(q.question) &&
                    attempts < MAX_RETRIES
                );
            } else {
                const difficulty = overrideDifficulty || getDifficultyFromRarity(enemyPokemon.rarity);
                setCurrentDiff(DIFFICULTY_COEFF[difficulty] || 1.0);
                itemMetaRef.current = { kind: 'chapter', topic, difficultyIndex: DIFFICULTY_INDEX[difficulty] };

                do {
                     q = generateLocalQuestion(topic, difficulty);
                     attempts++;
                } while (
                    questionHistoryRef.current.includes(q.question) &&
                    attempts < MAX_RETRIES
                );
            }

            const newHistory = [q.question, ...questionHistoryRef.current].slice(0, 5);
            questionHistoryRef.current = newHistory;
            
            // --- EFFICIENCY V LOGIC ---
            // If active, replace 2 wrong answers with empty strings or nulls to hide them
            if (efficiencyActive) {
                const correct = q.options[q.correctIndex];
                // Keep correct and one random distractor
                let otherIndex = (q.correctIndex + 1) % 4;
                // Create new options array
                const newOptions = q.options.map((opt, idx) => {
                    if (idx === q.correctIndex || idx === otherIndex) return opt;
                    return ""; // Empty string indicates filtered
                });
                q.options = newOptions;
            }

            setQuestion(q);
            setLoading(false);
            shownAtRef.current = Date.now();
            onQuestionLoaded?.();
        }, 400);
    };

    useEffect(() => {
        loadQuestion();
    }, [isCatchPhase, enemyPokemon.id, topic, questionSeed, overrideDifficulty]);

    // Writes the answer to the practice record (kept apart from the game save)
    const recordAttempt = (isCorrect: boolean) => {
        const meta = itemMetaRef.current;
        if (!meta) return;
        itemMetaRef.current = null; // one record per question

        const ms = Math.min(MAX_RESPONSE_MS, Math.max(0, Date.now() - shownAtRef.current));
        const profileKey = usePlayerStore.getState().trainerId;
        const name = useGameStore.getState().playerName;

        if (meta.kind === 'basics') {
            const result = PracticeStorage.recordBasicsAttempt(profileKey, name, meta.skillId, meta.level, isCorrect, ms);
            const skillName = getSkill(meta.skillId)?.name ?? 'Skill';
            if (result.change === 'up') showToast(`${skillName}: up to Level ${result.level}!`, 'success');
            if (result.change === 'down') showToast(`${skillName}: back to Level ${result.level} for more practice.`, 'info');
        } else {
            PracticeStorage.recordChapterAttempt(profileKey, name, meta.topic, meta.difficultyIndex, isCorrect, ms);
        }
    };

    // Response time starts when the player can actually answer, not while waiting for a turn
    // A question answered wrongly on the last turn is replaced when the next turn starts.
    const feedbackRef = useRef(feedback);
    feedbackRef.current = feedback;
    useEffect(() => {
        if (!canAnswer) return;
        if (feedbackRef.current === 'incorrect') loadQuestion();
        else shownAtRef.current = Date.now();
    }, [canAnswer]);

    const handleAnswer = (index: number) => {
        if (feedback !== null || !question) return;
        // Ignore clicks on filtered options
        if (question.options[index] === "") return;

        setSelectedOption(index);
        const isCorrect = index === question.correctIndex;
        recordAttempt(isCorrect);

        if (isCorrect) {
            setFeedback('correct');
            audioService.playSfx('correct');

            if (isCatchPhase) {
                setEffectivenessMsg('> Excellent Throw!');
            } else {
                const multiplier = getTypeEffectiveness(playerPokemon.type, enemyPokemon.type);
                if (multiplier > 1) setEffectivenessMsg("> It's Super Effective!");
                else if (multiplier < 1) setEffectivenessMsg("> It's not very effective...");
                else setEffectivenessMsg("> Direct Hit!");
            }

            setTimeout(() => {
                onCorrect(currentDiff);
                if (!isCatchPhase) {
                    setTimeout(() => loadQuestion(), 1500);
                }
            }, 1000);

        } else {
            setFeedback('incorrect');
            audioService.playSfx('incorrect');
            setEffectivenessMsg('> Missed!');
            onIncorrect();
        }
    };

    const continueAfterError = () => {
        audioService.playSfx('click');
        loadQuestion();
    };

    return {
        question,
        loading,
        selectedOption,
        feedback,
        effectivenessMsg,
        handleAnswer,
        continueAfterError 
    };
};
