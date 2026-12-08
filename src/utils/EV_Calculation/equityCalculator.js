/**
 * Equity Calculator - Actual hand vs range equity calculations
 * Replaces simplified category-based equity with actual matchup calculations
 */

const { Hand } = require('pokersolver');
const { estimateEquityVsCallingRange } = require('./MidEV/Step12/step12a');

/**
 * Calculate actual equity of a single hand vs an opponent's range
 * @param {Array<string>} hand - Hero's hand [card1, card2]
 * @param {Array<string>} board - Board cards
 * @param {Array<{combo: [string, string], weight: number}>} opponentRange - Opponent's range
 * @param {number} samples - Monte Carlo samples for non-river streets (default: 1000)
 * @returns {number} Equity (0-1)
 */
function calculateHandVsRangeEquity(hand, board, opponentRange, samples = 1000) {
    if (!hand || hand.length !== 2 || !board || !opponentRange || opponentRange.length === 0) {
        return 0.5; // Neutral equity if invalid inputs
    }

    // Convert single hand to range format
    const heroRange = [{ combo: hand, weight: 1.0 }];

    // Use existing equity calculation function
    const result = estimateEquityVsCallingRange({
        board,
        heroRange,
        callRange: opponentRange,
        samples
    });

    return result.equity;
}

/**
 * Calculate equity for each hand in a range vs an opponent's range
 * @param {Array<{combo: [string, string], weight: number}>} heroRange - Hero's range
 * @param {Array<string>} board - Board cards
 * @param {Array<{combo: [string, string], weight: number}>} opponentRange - Opponent's range
 * @param {number} samples - Monte Carlo samples (default: 500 for performance)
 * @returns {Array<{combo: [string, string], weight: number, equity: number}>}
 */
function calculateRangeVsRangeEquity(heroRange, board, opponentRange, samples = 500) {
    if (!heroRange || heroRange.length === 0 || !opponentRange || opponentRange.length === 0) {
        return heroRange.map(h => ({ ...h, equity: 0.5 }));
    }

    // For performance, calculate equity for the entire range at once
    const result = estimateEquityVsCallingRange({
        board,
        heroRange,
        callRange: opponentRange,
        samples
    });

    // If we have a single hand, return its equity
    if (heroRange.length === 1) {
        return [{ ...heroRange[0], equity: result.equity }];
    }

    // For multiple hands, we need to calculate individual equities
    // This is more expensive but more accurate
    return heroRange.map(hand => {
        const equity = calculateHandVsRangeEquity(hand.combo, board, opponentRange, samples);
        return { ...hand, equity };
    });
}

/**
 * Calculate board-specific hand strength (not just category)
 * Takes into account actual board texture and card interactions
 * @param {Array<string>} hand - Hand [card1, card2]
 * @param {Array<string>} board - Board cards
 * @param {Array<{combo: [string, string], weight: number}>} opponentRange - Opponent's range for context
 * @returns {Object} Detailed strength analysis
 */
function calculateBoardSpecificHandStrength(hand, board, opponentRange = null) {
    if (!hand || hand.length !== 2 || !board || board.length < 3) {
        return {
            category: 'air',
            strength: 0.2,
            boardInteraction: 'none',
            kickerQuality: 'none',
            nutted: false,
            vulnerable: true
        };
    }

    const allCards = [...hand, ...board];
    const handResult = Hand.solve(allCards);
    const category = mapHandNameToCategory(handResult.name);

    // Analyze board texture
    const boardRanks = board.map(c => c[0]);
    const boardSuits = board.map(c => c[1]);
    const handRanks = hand.map(c => c[0]);
    const handSuits = hand.map(c => c[1]);

    // Calculate board-specific factors
    const boardInteraction = analyzeBoardInteraction(hand, board, handResult);
    const kickerQuality = analyzeKickerQuality(hand, board, category);
    const nutted = isNuttedOnBoard(hand, board, category);
    const vulnerable = isVulnerableOnBoard(hand, board, category);

    // Calculate base strength with board context
    let strength = calculateContextualStrength(category, boardInteraction, kickerQuality, nutted, vulnerable, board);

    // If we have opponent range, calculate actual equity
    let actualEquity = null;
    if (opponentRange && opponentRange.length > 0) {
        actualEquity = calculateHandVsRangeEquity(hand, board, opponentRange, 500);
        // Blend category-based strength with actual equity
        strength = (strength * 0.3) + (actualEquity * 0.7);
    }

    return {
        category,
        strength,
        actualEquity,
        boardInteraction,
        kickerQuality,
        nutted,
        vulnerable,
        handRank: handResult.rank,
        boardTexture: analyzeBoardTexture(board)
    };
}

/**
 * Analyze how the hand interacts with the specific board
 */
function analyzeBoardInteraction(hand, board, handResult) {
    const boardRanks = board.map(c => c[0]);
    const handRanks = hand.map(c => c[0]);
    const rankOrder = '23456789TJQKA';

    // Check for top pair, overpair, etc.
    const boardMaxRank = Math.max(...boardRanks.map(r => rankOrder.indexOf(r)));
    const handMaxRank = Math.max(...handRanks.map(r => rankOrder.indexOf(r)));

    if (handResult.name === 'Pair') {
        const pairRank = handResult.cards[0].value;
        const pairRankIdx = rankOrder.indexOf(pairRank);
        
        if (pairRankIdx > boardMaxRank) {
            return 'overpair';
        } else if (pairRankIdx === boardMaxRank) {
            return 'top_pair';
        } else {
            // Check if it's second pair
            const sortedBoard = [...boardRanks].sort((a, b) => rankOrder.indexOf(b) - rankOrder.indexOf(a));
            if (pairRankIdx === rankOrder.indexOf(sortedBoard[1])) {
                return 'second_pair';
            }
            return 'underpair';
        }
    }

    // Check for sets vs trips
    if (handResult.name === 'Three of a Kind') {
        const tripsRank = handResult.cards[0].value;
        if (handRanks.includes(tripsRank)) {
            return 'set';
        }
        return 'trips';
    }

    // Check for two pair quality
    if (handResult.name === 'Two Pair') {
        const pairRanks = handResult.cards.filter((c, i, arr) =>
            arr.filter(x => x.value === c.value).length === 2
        ).map(c => c.value);
        
        if (handRanks.some(r => pairRanks.includes(r))) {
            const topPair = Math.max(...pairRanks.map(r => rankOrder.indexOf(r)));
            if (topPair > boardMaxRank) {
                return 'top_two_pair';
            }
            return 'two_pair';
        }
        return 'two_pair_board';
    }

    return 'standard';
}

/**
 * Analyze kicker quality for pair hands
 */
function analyzeKickerQuality(hand, board, category) {
    if (!category.includes('pair') && category !== 'top_pair' && category !== 'second_pair') {
        return 'n/a';
    }

    const boardRanks = board.map(c => c[0]);
    const handRanks = hand.map(c => c[0]);
    const rankOrder = '23456789TJQKA';

    // Find the pair rank
    const rankCounts = {};
    [...handRanks, ...boardRanks].forEach(r => {
        rankCounts[r] = (rankCounts[r] || 0) + 1;
    });

    const pairRank = Object.keys(rankCounts).find(r => rankCounts[r] >= 2);
    if (!pairRank) return 'n/a';

    // Find kicker (non-pair card from hand)
    const kicker = handRanks.find(r => r !== pairRank);
    if (!kicker) return 'n/a';

    const kickerIdx = rankOrder.indexOf(kicker);
    const boardMaxIdx = Math.max(...boardRanks.map(r => rankOrder.indexOf(r)));

    if (kickerIdx > boardMaxIdx) return 'top_kicker';
    if (kickerIdx === boardMaxIdx) return 'paired_kicker';
    if (kickerIdx >= rankOrder.indexOf('T')) return 'good_kicker';
    if (kickerIdx >= rankOrder.indexOf('7')) return 'medium_kicker';
    return 'weak_kicker';
}

/**
 * Check if hand is nutted on this board
 */
function isNuttedOnBoard(hand, board, category) {
    if (['straight_flush', 'quads', 'full_house'].includes(category)) {
        return true;
    }

    if (category === 'flush') {
        // Check if it's the nut flush
        const boardSuits = board.map(c => c[1]);
        const handSuits = hand.map(c => c[1]);
        const flushSuit = [...boardSuits, ...handSuits].find((s, i, arr) => 
            arr.filter(x => x === s).length >= 5
        );
        
        if (flushSuit) {
            const flushCards = [...hand, ...board].filter(c => c[1] === flushSuit);
            const rankOrder = '23456789TJQKA';
            const flushRanks = flushCards.map(c => rankOrder.indexOf(c[0]));
            const maxFlushRank = Math.max(...flushRanks);
            // Check if we have the Ace of the flush suit
            return hand.some(c => c[0] === 'A' && c[1] === flushSuit) && maxFlushRank === 12;
        }
    }

    if (category === 'straight') {
        // Check if it's the nut straight
        const allRanks = [...hand, ...board].map(c => c[0]);
        const rankOrder = '23456789TJQKA';
        const rankIndices = [...new Set(allRanks)].map(r => rankOrder.indexOf(r)).sort((a, b) => a - b);
        
        // Check for A-K-Q-J-T (nut straight)
        if (rankIndices.includes(12) && rankIndices.includes(11) && 
            rankIndices.includes(10) && rankIndices.includes(9) && rankIndices.includes(8)) {
            return true;
        }
    }

    return false;
}

/**
 * Check if hand is vulnerable on this board
 */
function isVulnerableOnBoard(hand, board, category) {
    const boardRanks = board.map(c => c[0]);
    const boardSuits = board.map(c => c[1]);
    const rankOrder = '23456789TJQKA';

    // Check for flush draws
    const suitCounts = {};
    boardSuits.forEach(s => suitCounts[s] = (suitCounts[s] || 0) + 1);
    const maxSuitCount = Math.max(...Object.values(suitCounts));
    if (maxSuitCount >= 3 && category !== 'flush') {
        return true; // Vulnerable to flush
    }

    // Check for straight draws
    const sortedRanks = [...new Set(boardRanks)].map(r => rankOrder.indexOf(r)).sort((a, b) => a - b);
    if (sortedRanks.length >= 3) {
        for (let i = 0; i <= sortedRanks.length - 3; i++) {
            const gap = sortedRanks[i + 2] - sortedRanks[i];
            if (gap <= 4 && category !== 'straight') {
                return true; // Vulnerable to straight
            }
        }
    }

    // Check for overcards
    const boardMaxRank = Math.max(...boardRanks.map(r => rankOrder.indexOf(r)));
    const handMaxRank = Math.max(...hand.map(c => rankOrder.indexOf(c[0])));
    if (category.includes('pair') && boardMaxRank > handMaxRank) {
        return true; // Vulnerable to overcards
    }

    return false;
}

/**
 * Calculate contextual strength based on board factors
 */
function calculateContextualStrength(category, boardInteraction, kickerQuality, nutted, vulnerable, board) {
    const categoryStrengths = {
        'straight_flush': 1.0,
        'quads': 0.98,
        'full_house': 0.95,
        'flush': 0.90,
        'straight': 0.85,
        'set': 0.80,
        'two_pair': 0.75,
        'overpair': 0.70,
        'top_pair': 0.65,
        'second_pair': 0.55,
        'pair': 0.45,
        'pair_board': 0.35,
        'air': 0.20
    };

    let strength = categoryStrengths[category] || 0.3;

    // Adjust for board interaction
    if (boardInteraction === 'overpair') strength += 0.05;
    if (boardInteraction === 'top_pair') {
        if (kickerQuality === 'top_kicker') strength += 0.05;
        else if (kickerQuality === 'weak_kicker') strength -= 0.10;
    }
    if (boardInteraction === 'set') strength += 0.05;
    if (boardInteraction === 'underpair') strength -= 0.15;

    // Adjust for nutted status
    if (nutted) strength += 0.05;
    if (vulnerable) strength -= 0.10;

    // Adjust for board texture
    const texture = analyzeBoardTexture(board);
    if (texture === 'wet' && !['flush', 'straight', 'set'].includes(category)) {
        strength -= 0.05; // Weaker on wet boards if not made
    }
    if (texture === 'dry' && category.includes('pair')) {
        strength += 0.05; // Stronger on dry boards
    }

    return Math.min(1.0, Math.max(0.0, strength));
}

/**
 * Analyze board texture
 */
function analyzeBoardTexture(board) {
    if (!board || board.length < 3) return 'unknown';

    const ranks = board.map(c => c[0]);
    const suits = board.map(c => c[1]);
    
    const suitCounts = {};
    suits.forEach(s => suitCounts[s] = (suitCounts[s] || 0) + 1);
    const maxSuitCount = Math.max(...Object.values(suitCounts));

    if (maxSuitCount >= 3) return 'wet';
    
    const rankOrder = '23456789TJQKA';
    const sortedRanks = [...new Set(ranks)].map(r => rankOrder.indexOf(r)).sort((a, b) => a - b);
    
    if (sortedRanks.length >= 3) {
        for (let i = 0; i <= sortedRanks.length - 3; i++) {
            const gap = sortedRanks[i + 2] - sortedRanks[i];
            if (gap <= 4) return 'wet';
        }
    }

    return 'dry';
}

/**
 * Map Hand.solve() name to category
 */
function mapHandNameToCategory(handName) {
    const mapping = {
        'Royal Flush': 'straight_flush',
        'Straight Flush': 'straight_flush',
        'Four of a Kind': 'quads',
        'Full House': 'full_house',
        'Flush': 'flush',
        'Straight': 'straight',
        'Three of a Kind': 'set',
        'Two Pair': 'two_pair',
        'Pair': 'pair',
        'High Card': 'air'
    };
    return mapping[handName] || 'air';
}

module.exports = {
    calculateHandVsRangeEquity,
    calculateRangeVsRangeEquity,
    calculateBoardSpecificHandStrength
};

