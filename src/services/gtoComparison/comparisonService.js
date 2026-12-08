/**
 * GTO Comparison Service
 * Compares our EV calculations with GTO solver results
 */

class GTOComparisonService {
    constructor(gtoSolverService) {
        this.gtoSolver = gtoSolverService;
    }

    /**
     * Compare our EV calculation with GTO solution
     * @param {Object} ourCalculation - Our EV calculation result
     * @param {Object} handData - Original hand data
     * @returns {Promise<Object>} Comparison results
     */
    async compareWithGTO(ourCalculation, handData) {
        try {
            // Get GTO solution
            const scenarioKey = this.gtoSolver.generateScenarioKey(handData);
            let gtoSolution = await this.gtoSolver.loadCachedSolution(scenarioKey);
            
            if (!gtoSolution) {
                gtoSolution = await this.gtoSolver.solveHand(handData);
                await this.gtoSolver.cacheSolution(scenarioKey, gtoSolution);
            }

            // Compare frequencies
            const frequencyComparison = this.compareFrequencies(
                ourCalculation.frequencies || {},
                gtoSolution.frequencies
            );

            // Compare EV
            const evComparison = this.compareEV(
                ourCalculation.ev || {},
                gtoSolution.ev
            );

            // Calculate accuracy metrics
            const accuracy = this.calculateAccuracy(
                frequencyComparison,
                evComparison
            );

            return {
                ourCalculation,
                gtoSolution,
                frequencyComparison,
                evComparison,
                accuracy,
                differences: {
                    frequencyDelta: frequencyComparison.totalDelta,
                    evDelta: evComparison.totalDelta,
                    accuracy: accuracy.overall
                },
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            console.error('GTO comparison error:', error);
            return {
                error: error.message,
                ourCalculation,
                gtoSolution: null
            };
        }
    }

    /**
     * Compare response frequencies
     * @param {Object} ourFreq - Our calculated frequencies
     * @param {Object} gtoFreq - GTO frequencies
     * @returns {Object} Comparison results
     */
    compareFrequencies(ourFreq, gtoFreq) {
        const actions = ['fold', 'call', 'raise'];
        const differences = {};
        let totalDelta = 0;

        actions.forEach(action => {
            const our = ourFreq[action] || 0;
            const gto = gtoFreq[action] || 0;
            const delta = Math.abs(our - gto);
            const percentDiff = gto > 0 ? (delta / gto) * 100 : 0;

            differences[action] = {
                our: our,
                gto: gto,
                delta: delta,
                percentDiff: percentDiff
            };

            totalDelta += delta;
        });

        return {
            differences,
            totalDelta: totalDelta / actions.length, // Average delta
            actions
        };
    }

    /**
     * Compare EV values
     * @param {Object} ourEV - Our calculated EV
     * @param {Object} gtoEV - GTO EV
     * @returns {Object} Comparison results
     */
    compareEV(ourEV, gtoEV) {
        const actions = ['fold', 'call', 'raise'];
        const differences = {};
        let totalDelta = 0;

        actions.forEach(action => {
            const our = ourEV[action] || 0;
            const gto = gtoEV[action] || 0;
            const delta = Math.abs(our - gto);
            const percentDiff = gto !== 0 ? (delta / Math.abs(gto)) * 100 : 0;

            differences[action] = {
                our: our,
                gto: gto,
                delta: delta,
                percentDiff: percentDiff
            };

            totalDelta += delta;
        });

        // Compare total EV
        const ourTotal = ourEV.total || 0;
        const gtoTotal = gtoEV.total || 0;
        const totalDeltaPercent = gtoTotal !== 0 ? 
            (Math.abs(ourTotal - gtoTotal) / Math.abs(gtoTotal)) * 100 : 0;

        return {
            differences,
            totalDelta: totalDelta / actions.length,
            totalEV: {
                our: ourTotal,
                gto: gtoTotal,
                delta: Math.abs(ourTotal - gtoTotal),
                percentDiff: totalDeltaPercent
            },
            actions
        };
    }

    /**
     * Calculate accuracy metrics
     * @param {Object} frequencyComparison - Frequency comparison results
     * @param {Object} evComparison - EV comparison results
     * @returns {Object} Accuracy metrics
     */
    calculateAccuracy(frequencyComparison, evComparison) {
        // Frequency accuracy (lower delta = better)
        const frequencyAccuracy = Math.max(0, 100 - (frequencyComparison.totalDelta * 100));
        
        // EV accuracy (lower percent diff = better)
        const evAccuracy = Math.max(0, 100 - evComparison.totalEV.percentDiff);

        // Overall accuracy (weighted average)
        const overall = (frequencyAccuracy * 0.4) + (evAccuracy * 0.6);

        return {
            frequency: frequencyAccuracy,
            ev: evAccuracy,
            overall: overall,
            grade: this.getGrade(overall)
        };
    }

    /**
     * Get letter grade for accuracy
     * @param {number} accuracy - Accuracy percentage
     * @returns {string} Letter grade
     */
    getGrade(accuracy) {
        if (accuracy >= 95) return 'A+';
        if (accuracy >= 90) return 'A';
        if (accuracy >= 85) return 'B+';
        if (accuracy >= 80) return 'B';
        if (accuracy >= 75) return 'C+';
        if (accuracy >= 70) return 'C';
        if (accuracy >= 65) return 'D';
        return 'F';
    }

    /**
     * Generate comparison report
     * @param {Object} comparison - Comparison results
     * @returns {string} Formatted report
     */
    generateReport(comparison) {
        if (comparison.error) {
            return `Error: ${comparison.error}`;
        }

        const { frequencyComparison, evComparison, accuracy } = comparison;

        let report = '\n=== GTO Comparison Report ===\n\n';
        
        report += 'Response Frequencies:\n';
        frequencyComparison.actions.forEach(action => {
            const diff = frequencyComparison.differences[action];
            report += `  ${action.toUpperCase()}:\n`;
            report += `    Our: ${(diff.our * 100).toFixed(2)}%\n`;
            report += `    GTO: ${(diff.gto * 100).toFixed(2)}%\n`;
            report += `    Delta: ${(diff.delta * 100).toFixed(2)}% (${diff.percentDiff.toFixed(2)}% diff)\n`;
        });

        report += '\nExpected Value:\n';
        evComparison.actions.forEach(action => {
            const diff = evComparison.differences[action];
            report += `  ${action.toUpperCase()}:\n`;
            report += `    Our: ${diff.our.toFixed(2)}\n`;
            report += `    GTO: ${diff.gto.toFixed(2)}\n`;
            report += `    Delta: ${diff.delta.toFixed(2)} (${diff.percentDiff.toFixed(2)}% diff)\n`;
        });

        report += `\nTotal EV:\n`;
        report += `  Our: ${evComparison.totalEV.our.toFixed(2)}\n`;
        report += `  GTO: ${evComparison.totalEV.gto.toFixed(2)}\n`;
        report += `  Delta: ${evComparison.totalEV.delta.toFixed(2)} (${evComparison.totalEV.percentDiff.toFixed(2)}% diff)\n`;

        report += `\nAccuracy: ${accuracy.overall.toFixed(2)}% (Grade: ${accuracy.grade})\n`;
        report += `  Frequency: ${accuracy.frequency.toFixed(2)}%\n`;
        report += `  EV: ${accuracy.ev.toFixed(2)}%\n`;

        return report;
    }
}

module.exports = GTOComparisonService;

