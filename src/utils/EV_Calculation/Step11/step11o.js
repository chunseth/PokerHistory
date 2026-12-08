/**
 * Step 11o: Nash Equilibrium GTO Response Frequencies
 * Applies game theory optimal frequencies based on pot odds, position, and board texture.
 * Can override weighted probabilities from step 11o1 when GTO principles strongly suggest different frequencies.
 * 
 * @param {Object} hand - The hand object with bettingActions and board
 * @param {Array} actions - Array of all postflop actions
 * @param {number} actionIndex - Index of the current action
 * @param {string} opponentId - The opponent's player ID
 * @param {Object} weightedProbabilities - Weighted probabilities from step 11o1
 * @param {Object} potOdds - Pot odds analysis from step 11b
 * @param {Object} playerAction - The player's action analysis from step 11a
 * @param {Object} boardTexture - Board texture analysis from step 11n
 * @param {Object} position - Position information
 * @param {Object} stackDepth - Stack depth information
 * @returns {Object} GTO response frequencies with Nash equilibrium validation
 */
function calculateNashEquilibriumGTOResponses(
    hand,
    actions,
    actionIndex,
    opponentId,
    weightedProbabilities = {},
    potOdds = {},
    playerAction = {},
    boardTexture = {},
    position = {},
    stackDepth = {}
) {
    // Extract current action context
    const currentAction = actions[actionIndex];
    const street = determineStreet(currentAction, hand);
    const betSize = playerAction.betSize || 0;
    const potSize = potOdds.potSize || 100;
    const betToPotRatio = betSize / potSize;
    
    // Get base GTO frequencies based on bet sizing, board texture, and position
    const baseGTOResponses = getBaseGTOResponses(betToPotRatio, street, boardTexture, position);
    
    // Apply position-based GTO adjustments
    const positionGTOResponses = applyPositionGTOAdjustments(
        baseGTOResponses,
        position,
        street
    );
    
    // Apply board texture GTO adjustments
    const textureGTOResponses = applyBoardTextureGTOAdjustments(
        positionGTOResponses,
        boardTexture,
        street
    );
    
    // Apply stack depth GTO adjustments
    const stackGTOResponses = applyStackDepthGTOAdjustments(
        textureGTOResponses,
        stackDepth,
        betToPotRatio
    );
    
    // Get range strength for pot odds adjustments (if available from step 11c)
    const rangeStrength = boardTexture.rangeStrength || {};
    
    // Apply pot odds GTO adjustments with range distribution
    const potOddsGTOResponses = applyPotOddsGTOAdjustments(
        stackGTOResponses,
        potOdds,
        street,
        rangeStrength
    );
    
    // Calculate Nash equilibrium validation
    const nashValidation = validateNashEquilibrium(
        potOddsGTOResponses,
        weightedProbabilities,
        potOdds,
        boardTexture
    );
    
    // Determine final frequencies (GTO vs weighted)
    const finalFrequencies = determineFinalFrequencies(
        potOddsGTOResponses,
        weightedProbabilities,
        nashValidation,
        potOdds,
        boardTexture,
        position,
        stackDepth,
        street
    );
    
    // Calculate GTO confidence and override strength
    const gtoConfidence = calculateGTOConfidence(
        potOdds,
        boardTexture,
        position,
        stackDepth,
        street
    );
    
    return {
        frequencies: finalFrequencies,
        gtoResponses: potOddsGTOResponses,
        weightedResponses: weightedProbabilities.probabilities || {},
        nashValidation: nashValidation,
        gtoConfidence: gtoConfidence,
        overrideStrength: calculateOverrideStrength(gtoConfidence, nashValidation),
        metadata: {
            betToPotRatio: betToPotRatio,
            street: street,
            baseGTOResponses: baseGTOResponses,
            adjustments: {
                position: positionGTOResponses,
                texture: textureGTOResponses,
                stack: stackGTOResponses,
                potOdds: potOddsGTOResponses
            }
        }
    };
}

/**
 * Determine the current street based on action and hand
 */
function determineStreet(action, hand) {
    if (!action || !hand.board) return 'unknown';
    
    const boardLength = hand.board.length;
    if (boardLength === 3) return 'flop';
    if (boardLength === 4) return 'turn';
    if (boardLength === 5) return 'river';
    
    return 'unknown';
}

/**
 * Get base GTO responses based on bet sizing, board texture, position, and street
 * Uses interaction matrices for more accurate frequencies
 */
function getBaseGTOResponses(betToPotRatio, street, boardTexture = {}, position = {}) {
    // Get base frequencies from interaction matrix
    const baseResponses = getBetSizingBoardTexturePositionMatrix(
        betToPotRatio,
        boardTexture,
        position,
        street
    );
    
    return baseResponses;
}

/**
 * Bet sizing × board texture × position interaction matrix
 * Provides more accurate GTO frequencies based on all three factors
 */
function getBetSizingBoardTexturePositionMatrix(betToPotRatio, boardTexture, position, street) {
    // Determine bet sizing category
    let betSizeCategory = 'medium';
    if (betToPotRatio <= 0.33) betSizeCategory = 'small';
    else if (betToPotRatio <= 0.66) betSizeCategory = 'medium';
    else if (betToPotRatio <= 1.0) betSizeCategory = 'large';
    else betSizeCategory = 'overbet';
    
    // Determine board texture category
    const texture = boardTexture.texture || 'dry';
    const isWet = texture === 'wet' || boardTexture.isWet;
    const isDry = texture === 'dry' || (!isWet && !boardTexture.isConnected);
    const isConnected = texture === 'connected' || boardTexture.isConnected;
    const isPaired = texture === 'paired' || boardTexture.isPaired;
    
    // Determine position
    const isIP = position.isInPosition || false;
    const isBlindVsBlind = position.isBlindVsBlind || false;
    
    // Base matrix: [betSize][texture][position][street]
    // Format: { fold, call, raise }
    const matrix = {
        small: {
            wet: {
                IP: { flop: { fold: 0.25, call: 0.65, raise: 0.10 }, turn: { fold: 0.30, call: 0.60, raise: 0.10 }, river: { fold: 0.35, call: 0.55, raise: 0.10 } },
                OOP: { flop: { fold: 0.30, call: 0.60, raise: 0.10 }, turn: { fold: 0.35, call: 0.55, raise: 0.10 }, river: { fold: 0.40, call: 0.50, raise: 0.10 } },
                BvB: { flop: { fold: 0.20, call: 0.65, raise: 0.15 }, turn: { fold: 0.25, call: 0.60, raise: 0.15 }, river: { fold: 0.30, call: 0.55, raise: 0.15 } }
            },
            dry: {
                IP: { flop: { fold: 0.35, call: 0.55, raise: 0.10 }, turn: { fold: 0.40, call: 0.50, raise: 0.10 }, river: { fold: 0.45, call: 0.45, raise: 0.10 } },
                OOP: { flop: { fold: 0.40, call: 0.50, raise: 0.10 }, turn: { fold: 0.45, call: 0.45, raise: 0.10 }, river: { fold: 0.50, call: 0.40, raise: 0.10 } },
                BvB: { flop: { fold: 0.30, call: 0.55, raise: 0.15 }, turn: { fold: 0.35, call: 0.50, raise: 0.15 }, river: { fold: 0.40, call: 0.45, raise: 0.15 } }
            },
            connected: {
                IP: { flop: { fold: 0.30, call: 0.60, raise: 0.10 }, turn: { fold: 0.35, call: 0.55, raise: 0.10 }, river: { fold: 0.40, call: 0.50, raise: 0.10 } },
                OOP: { flop: { fold: 0.35, call: 0.55, raise: 0.10 }, turn: { fold: 0.40, call: 0.50, raise: 0.10 }, river: { fold: 0.45, call: 0.45, raise: 0.10 } },
                BvB: { flop: { fold: 0.25, call: 0.60, raise: 0.15 }, turn: { fold: 0.30, call: 0.55, raise: 0.15 }, river: { fold: 0.35, call: 0.50, raise: 0.15 } }
            },
            paired: {
                IP: { flop: { fold: 0.40, call: 0.50, raise: 0.10 }, turn: { fold: 0.45, call: 0.45, raise: 0.10 }, river: { fold: 0.50, call: 0.40, raise: 0.10 } },
                OOP: { flop: { fold: 0.45, call: 0.45, raise: 0.10 }, turn: { fold: 0.50, call: 0.40, raise: 0.10 }, river: { fold: 0.55, call: 0.35, raise: 0.10 } },
                BvB: { flop: { fold: 0.35, call: 0.50, raise: 0.15 }, turn: { fold: 0.40, call: 0.45, raise: 0.15 }, river: { fold: 0.45, call: 0.40, raise: 0.15 } }
            }
        },
        medium: {
            wet: {
                IP: { flop: { fold: 0.45, call: 0.45, raise: 0.10 }, turn: { fold: 0.50, call: 0.40, raise: 0.10 }, river: { fold: 0.55, call: 0.35, raise: 0.10 } },
                OOP: { flop: { fold: 0.50, call: 0.40, raise: 0.10 }, turn: { fold: 0.55, call: 0.35, raise: 0.10 }, river: { fold: 0.60, call: 0.30, raise: 0.10 } },
                BvB: { flop: { fold: 0.40, call: 0.45, raise: 0.15 }, turn: { fold: 0.45, call: 0.40, raise: 0.15 }, river: { fold: 0.50, call: 0.35, raise: 0.15 } }
            },
            dry: {
                IP: { flop: { fold: 0.50, call: 0.40, raise: 0.10 }, turn: { fold: 0.55, call: 0.35, raise: 0.10 }, river: { fold: 0.60, call: 0.30, raise: 0.10 } },
                OOP: { flop: { fold: 0.55, call: 0.35, raise: 0.10 }, turn: { fold: 0.60, call: 0.30, raise: 0.10 }, river: { fold: 0.65, call: 0.25, raise: 0.10 } },
                BvB: { flop: { fold: 0.45, call: 0.40, raise: 0.15 }, turn: { fold: 0.50, call: 0.35, raise: 0.15 }, river: { fold: 0.55, call: 0.30, raise: 0.15 } }
            },
            connected: {
                IP: { flop: { fold: 0.48, call: 0.42, raise: 0.10 }, turn: { fold: 0.53, call: 0.37, raise: 0.10 }, river: { fold: 0.58, call: 0.32, raise: 0.10 } },
                OOP: { flop: { fold: 0.53, call: 0.37, raise: 0.10 }, turn: { fold: 0.58, call: 0.32, raise: 0.10 }, river: { fold: 0.63, call: 0.27, raise: 0.10 } },
                BvB: { flop: { fold: 0.43, call: 0.42, raise: 0.15 }, turn: { fold: 0.48, call: 0.37, raise: 0.15 }, river: { fold: 0.53, call: 0.32, raise: 0.15 } }
            },
            paired: {
                IP: { flop: { fold: 0.55, call: 0.35, raise: 0.10 }, turn: { fold: 0.60, call: 0.30, raise: 0.10 }, river: { fold: 0.65, call: 0.25, raise: 0.10 } },
                OOP: { flop: { fold: 0.60, call: 0.30, raise: 0.10 }, turn: { fold: 0.65, call: 0.25, raise: 0.10 }, river: { fold: 0.70, call: 0.20, raise: 0.10 } },
                BvB: { flop: { fold: 0.50, call: 0.35, raise: 0.15 }, turn: { fold: 0.55, call: 0.30, raise: 0.15 }, river: { fold: 0.60, call: 0.25, raise: 0.15 } }
            }
        },
        large: {
            wet: {
                IP: { flop: { fold: 0.65, call: 0.30, raise: 0.05 }, turn: { fold: 0.70, call: 0.25, raise: 0.05 }, river: { fold: 0.75, call: 0.20, raise: 0.05 } },
                OOP: { flop: { fold: 0.70, call: 0.25, raise: 0.05 }, turn: { fold: 0.75, call: 0.20, raise: 0.05 }, river: { fold: 0.80, call: 0.15, raise: 0.05 } },
                BvB: { flop: { fold: 0.60, call: 0.30, raise: 0.10 }, turn: { fold: 0.65, call: 0.25, raise: 0.10 }, river: { fold: 0.70, call: 0.20, raise: 0.10 } }
            },
            dry: {
                IP: { flop: { fold: 0.70, call: 0.25, raise: 0.05 }, turn: { fold: 0.75, call: 0.20, raise: 0.05 }, river: { fold: 0.80, call: 0.15, raise: 0.05 } },
                OOP: { flop: { fold: 0.75, call: 0.20, raise: 0.05 }, turn: { fold: 0.80, call: 0.15, raise: 0.05 }, river: { fold: 0.85, call: 0.10, raise: 0.05 } },
                BvB: { flop: { fold: 0.65, call: 0.25, raise: 0.10 }, turn: { fold: 0.70, call: 0.20, raise: 0.10 }, river: { fold: 0.75, call: 0.15, raise: 0.10 } }
            },
            connected: {
                IP: { flop: { fold: 0.68, call: 0.27, raise: 0.05 }, turn: { fold: 0.73, call: 0.22, raise: 0.05 }, river: { fold: 0.78, call: 0.17, raise: 0.05 } },
                OOP: { flop: { fold: 0.73, call: 0.22, raise: 0.05 }, turn: { fold: 0.78, call: 0.17, raise: 0.05 }, river: { fold: 0.83, call: 0.12, raise: 0.05 } },
                BvB: { flop: { fold: 0.63, call: 0.27, raise: 0.10 }, turn: { fold: 0.68, call: 0.22, raise: 0.10 }, river: { fold: 0.73, call: 0.17, raise: 0.10 } }
            },
            paired: {
                IP: { flop: { fold: 0.75, call: 0.20, raise: 0.05 }, turn: { fold: 0.80, call: 0.15, raise: 0.05 }, river: { fold: 0.85, call: 0.10, raise: 0.05 } },
                OOP: { flop: { fold: 0.80, call: 0.15, raise: 0.05 }, turn: { fold: 0.85, call: 0.10, raise: 0.05 }, river: { fold: 0.90, call: 0.05, raise: 0.05 } },
                BvB: { flop: { fold: 0.70, call: 0.20, raise: 0.10 }, turn: { fold: 0.75, call: 0.15, raise: 0.10 }, river: { fold: 0.80, call: 0.10, raise: 0.10 } }
            }
        },
        overbet: {
            wet: {
                IP: { flop: { fold: 0.75, call: 0.20, raise: 0.05 }, turn: { fold: 0.80, call: 0.15, raise: 0.05 }, river: { fold: 0.85, call: 0.10, raise: 0.05 } },
                OOP: { flop: { fold: 0.80, call: 0.15, raise: 0.05 }, turn: { fold: 0.85, call: 0.10, raise: 0.05 }, river: { fold: 0.90, call: 0.05, raise: 0.05 } },
                BvB: { flop: { fold: 0.70, call: 0.20, raise: 0.10 }, turn: { fold: 0.75, call: 0.15, raise: 0.10 }, river: { fold: 0.80, call: 0.10, raise: 0.10 } }
            },
            dry: {
                IP: { flop: { fold: 0.80, call: 0.15, raise: 0.05 }, turn: { fold: 0.85, call: 0.10, raise: 0.05 }, river: { fold: 0.90, call: 0.05, raise: 0.05 } },
                OOP: { flop: { fold: 0.85, call: 0.10, raise: 0.05 }, turn: { fold: 0.90, call: 0.05, raise: 0.05 }, river: { fold: 0.95, call: 0.00, raise: 0.05 } },
                BvB: { flop: { fold: 0.75, call: 0.15, raise: 0.10 }, turn: { fold: 0.80, call: 0.10, raise: 0.10 }, river: { fold: 0.85, call: 0.05, raise: 0.10 } }
            },
            connected: {
                IP: { flop: { fold: 0.78, call: 0.17, raise: 0.05 }, turn: { fold: 0.83, call: 0.12, raise: 0.05 }, river: { fold: 0.88, call: 0.07, raise: 0.05 } },
                OOP: { flop: { fold: 0.83, call: 0.12, raise: 0.05 }, turn: { fold: 0.88, call: 0.07, raise: 0.05 }, river: { fold: 0.93, call: 0.02, raise: 0.05 } },
                BvB: { flop: { fold: 0.73, call: 0.17, raise: 0.10 }, turn: { fold: 0.78, call: 0.12, raise: 0.10 }, river: { fold: 0.83, call: 0.07, raise: 0.10 } }
            },
            paired: {
                IP: { flop: { fold: 0.85, call: 0.10, raise: 0.05 }, turn: { fold: 0.90, call: 0.05, raise: 0.05 }, river: { fold: 0.95, call: 0.00, raise: 0.05 } },
                OOP: { flop: { fold: 0.90, call: 0.05, raise: 0.05 }, turn: { fold: 0.95, call: 0.00, raise: 0.05 }, river: { fold: 0.98, call: 0.00, raise: 0.02 } },
                BvB: { flop: { fold: 0.80, call: 0.10, raise: 0.10 }, turn: { fold: 0.85, call: 0.05, raise: 0.10 }, river: { fold: 0.90, call: 0.00, raise: 0.10 } }
            }
        }
    };
    
    // Select texture category
    let textureKey = 'dry';
    if (isWet) textureKey = 'wet';
    else if (isConnected) textureKey = 'connected';
    else if (isPaired) textureKey = 'paired';
    
    // Select position category
    let posKey = 'OOP';
    if (isBlindVsBlind) posKey = 'BvB';
    else if (isIP) posKey = 'IP';
    
    // Get base responses from matrix
    const baseResponses = matrix[betSizeCategory]?.[textureKey]?.[posKey]?.[street] || 
                         { fold: 0.5, call: 0.4, raise: 0.1 };
    
    return { ...baseResponses };
}

/**
 * Apply position-based GTO adjustments
 * Note: Base responses already include position, so this is for fine-tuning
 */
function applyPositionGTOAdjustments(baseResponses, position, street) {
    // Position is already factored into the matrix, so minimal adjustments here
    const adjusted = { ...baseResponses };
    
    // Fine-tune if needed based on specific position dynamics
    // (Most adjustments are already in the matrix)
    
    return adjusted;
}

/**
 * Apply board texture GTO adjustments
 * Note: Base responses already include board texture, so this is for fine-tuning
 */
function applyBoardTextureGTOAdjustments(baseResponses, boardTexture, street) {
    const adjusted = { ...baseResponses };
    
    // Fine-tune based on range strength vs board texture interaction
    // (This will be enhanced when we have range distribution metrics)
    
    return adjusted;
}

/**
 * Apply stack depth GTO adjustments
 */
function applyStackDepthGTOAdjustments(baseResponses, stackDepth, betToPotRatio) {
    const adjusted = { ...baseResponses };
    
    if (stackDepth.isShort) {
        // Short stack: more all-in or fold
        adjusted.fold += 0.2;
        adjusted.call -= 0.2;
    } else if (stackDepth.isDeep) {
        // Deep stack: more calling with draws
        adjusted.call += 0.1;
        adjusted.fold -= 0.1;
    }
    
    return adjusted;
}

/**
 * Apply pot odds GTO adjustments with range distribution consideration
 */
function applyPotOddsGTOAdjustments(baseResponses, potOdds, street, rangeStrength = {}) {
    const adjusted = { ...baseResponses };
    
    if (potOdds.potOddsRatio) {
        const potOddsRatio = potOdds.potOddsRatio;
        const polarization = rangeStrength.polarization || 0;
        const rangeShape = rangeStrength.rangeShape || 'balanced';
        
        // GTO calling frequency should be roughly equal to pot odds
        // But adjust based on range polarization
        let potOddsAdjustment = 0;
        
        if (potOddsRatio > 0.4) {
            // Good pot odds: more calling
            potOddsAdjustment = 0.2;
        } else if (potOddsRatio < 0.2) {
            // Poor pot odds: more folding
            potOddsAdjustment = -0.2;
        }
        
        // Adjust for range polarization
        // Polarized ranges call less frequently (more fold/raise)
        if (polarization > 0.6) {
            potOddsAdjustment *= 0.7; // Reduce pot odds adjustment for polarized ranges
        }
        
        // Adjust for range shape
        if (rangeShape === 'value_heavy') {
            // Value-heavy ranges call more (fewer folds)
            potOddsAdjustment *= 1.2;
        } else if (rangeShape === 'weak') {
            // Weak ranges fold more
            potOddsAdjustment *= 0.8;
        }
        
        adjusted.call += potOddsAdjustment;
        adjusted.fold -= potOddsAdjustment;
    }
    
    return adjusted;
}

/**
 * Validate Nash equilibrium principles
 */
function validateNashEquilibrium(gtoResponses, weightedProbabilities, potOdds, boardTexture) {
    const validation = {
        isValid: true,
        issues: [],
        recommendations: []
    };
    
    // Check if frequencies sum to 1.0
    const total = gtoResponses.fold + gtoResponses.call + gtoResponses.raise;
    if (Math.abs(total - 1.0) > 0.01) {
        validation.isValid = false;
        validation.issues.push('Frequencies do not sum to 1.0');
    }
    
    // Check for negative frequencies
    if (gtoResponses.fold < 0 || gtoResponses.call < 0 || gtoResponses.raise < 0) {
        validation.isValid = false;
        validation.issues.push('Negative frequencies detected');
    }
    
    // Check pot odds vs calling frequency
    if (potOdds.potOddsRatio && gtoResponses.call < potOdds.potOddsRatio * 0.5) {
        validation.recommendations.push('Consider increasing call frequency for better pot odds');
    }
    
    // Check board texture vs frequency distribution
    if (boardTexture.isWet && gtoResponses.call < 0.4) {
        validation.recommendations.push('Consider higher call frequency on wet boards');
    }
    
    return validation;
}

/**
 * Determine final frequencies (GTO vs weighted)
 */
function determineFinalFrequencies(gtoResponses, weightedProbabilities, nashValidation, potOdds, boardTexture, position, stackDepth, street) {
    const weighted = weightedProbabilities.probabilities || {};
    
    // If GTO validation fails, use weighted probabilities
    if (!nashValidation.isValid) {
        return weighted;
    }
    
    // Calculate GTO confidence with proper parameters
    const gtoConfidence = calculateGTOConfidence(potOdds, boardTexture, position, stackDepth, street);
    
    // If GTO confidence is high, use GTO responses
    if (gtoConfidence > 0.8) {
        return gtoResponses;
    }
    
    // Otherwise, blend GTO and weighted responses
    const blendFactor = gtoConfidence;
    return {
        fold: gtoResponses.fold * blendFactor + (weighted.fold || 0.5) * (1 - blendFactor),
        call: gtoResponses.call * blendFactor + (weighted.call || 0.3) * (1 - blendFactor),
        raise: gtoResponses.raise * blendFactor + (weighted.raise || 0.2) * (1 - blendFactor)
    };
}

/**
 * Calculate GTO confidence level
 */
function calculateGTOConfidence(potOdds, boardTexture, position, stackDepth, street) {
    let confidence = 0.5; // Base confidence
    
    // Pot odds confidence
    if (potOdds && potOdds.potOddsRatio) {
        confidence += 0.2;
    }
    
    // Board texture confidence
    if (boardTexture && (boardTexture.isWet || boardTexture.isDry)) {
        confidence += 0.15;
    }
    
    // Position confidence
    if (position && (position.isInPosition !== undefined || position.isBlindVsBlind)) {
        confidence += 0.1;
    }
    
    // Stack depth confidence
    if (stackDepth && (stackDepth.isShort || stackDepth.isDeep)) {
        confidence += 0.1;
    }
    
    // Street confidence
    if (street && street !== 'unknown') {
        confidence += 0.05;
    }
    
    return Math.min(1.0, confidence);
}

/**
 * Calculate override strength for GTO vs weighted
 */
function calculateOverrideStrength(gtoConfidence, nashValidation) {
    let strength = gtoConfidence;
    
    // Reduce strength if Nash validation has issues
    if (!nashValidation.isValid) {
        strength *= 0.5;
    }
    
    // Increase strength if GTO recommendations align with validation
    if (nashValidation.recommendations.length > 0) {
        strength += 0.1;
    }
    
    return Math.min(1.0, strength);
}

module.exports = {
    calculateNashEquilibriumGTOResponses
}; 