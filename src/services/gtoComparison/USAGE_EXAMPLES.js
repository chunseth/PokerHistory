/**
 * TexasSolver Service Usage Examples
 * 
 * This file contains practical examples of how to use the TexasSolver service
 * to compare your EV calculations with GTO solutions.
 */

const TexasSolverService = require('./texasSolverService');
const GTOComparisonService = require('./comparisonService');

// ============================================================================
// Example 1: Basic Single Hand Comparison
// ============================================================================

async function example1_BasicComparison() {
    console.log('\n=== Example 1: Basic Single Hand Comparison ===\n');

    // Initialize services
    const solver = new TexasSolverService({
        solverPath: './TexasSolver',
        outputDir: './data/gto_solutions'
    });
    const comparison = new GTOComparisonService(solver);

    // Hand data
    const handData = {
        heroHoleCards: ['As', 'Ks'],
        board: ['Qh', 'Jh', 'Th'],
        potSize: 100,
        betSize: 50,
        street: 'flop',
        position: 'BTN'
    };

    // Your EV calculation (from your pipeline)
    const ourCalculation = {
        frequencies: { fold: 0.3, call: 0.5, raise: 0.2 },
        ev: { fold: 0, call: 12, raise: 18, total: 13.5 }
    };

    try {
        // Compare
        const result = await comparison.compareWithGTO(ourCalculation, handData);
        
        // Print report
        console.log(comparison.generateReport(result));
        
        // Access specific metrics
        console.log('\nKey Metrics:');
        console.log(`  Overall Accuracy: ${result.accuracy.overall.toFixed(2)}%`);
        console.log(`  Grade: ${result.accuracy.grade}`);
        console.log(`  Frequency Delta: ${result.differences.frequencyDelta.toFixed(4)}`);
        console.log(`  EV Delta: ${result.differences.evDelta.toFixed(2)}`);
    } catch (error) {
        console.error('Error:', error.message);
    }
}

// ============================================================================
// Example 2: Batch Validation
// ============================================================================

async function example2_BatchValidation() {
    console.log('\n=== Example 2: Batch Validation ===\n');

    const solver = new TexasSolverService();
    const comparison = new GTOComparisonService(solver);

    // Multiple hands to validate
    const hands = [
        {
            heroHoleCards: ['As', 'Ks'],
            board: ['Qh', 'Jh', 'Th'],
            potSize: 100,
            betSize: 50,
            street: 'flop',
            position: 'BTN'
        },
        {
            heroHoleCards: ['Ah', 'Ad'],
            board: ['2c', '7d', '9h'],
            potSize: 200,
            betSize: 100,
            street: 'flop',
            position: 'BB'
        },
        // Add more hands...
    ];

    // Simulate your EV calculations
    const ourCalculations = hands.map(hand => ({
        frequencies: { fold: 0.4, call: 0.4, raise: 0.2 },
        ev: { fold: 0, call: 10, raise: 15, total: 11 }
    }));

    const results = [];
    for (let i = 0; i < hands.length; i++) {
        try {
            const result = await comparison.compareWithGTO(ourCalculations[i], hands[i]);
            results.push({
                handIndex: i,
                accuracy: result.accuracy.overall,
                grade: result.accuracy.grade,
                frequencyDelta: result.differences.frequencyDelta,
                evDelta: result.differences.evDelta
            });
            console.log(`Hand ${i + 1}: ${result.accuracy.overall.toFixed(2)}% (${result.accuracy.grade})`);
        } catch (error) {
            console.error(`Hand ${i + 1} error:`, error.message);
        }
    }

    // Summary statistics
    const avgAccuracy = results.reduce((sum, r) => sum + r.accuracy, 0) / results.length;
    const avgFreqDelta = results.reduce((sum, r) => sum + r.frequencyDelta, 0) / results.length;
    const avgEvDelta = results.reduce((sum, r) => sum + r.evDelta, 0) / results.length;

    console.log('\n=== Summary ===');
    console.log(`Average Accuracy: ${avgAccuracy.toFixed(2)}%`);
    console.log(`Average Frequency Delta: ${avgFreqDelta.toFixed(4)}`);
    console.log(`Average EV Delta: ${avgEvDelta.toFixed(2)}`);
}

// ============================================================================
// Example 3: Integration with EV Pipeline
// ============================================================================

async function example3_IntegrationWithPipeline() {
    console.log('\n=== Example 3: Integration with EV Pipeline ===\n');

    // Simulate your EV calculation function
    function calculateEV(handData) {
        // Your actual EV calculation logic here
        return {
            frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
            ev: { fold: 0, call: 10, raise: 15, total: 11.5 }
        };
    }

    const solver = new TexasSolverService();
    const comparison = new GTOComparisonService(solver);

    const handData = {
        heroHoleCards: ['As', 'Ks'],
        board: ['Qh', 'Jh', 'Th'],
        potSize: 100,
        betSize: 50,
        street: 'flop',
        position: 'BTN'
    };

    // Calculate EV
    const ourResult = calculateEV(handData);

    // Compare with GTO (can be done async/background)
    try {
        const comparisonResult = await comparison.compareWithGTO(ourResult, handData);
        
        // Return combined result
        return {
            ...ourResult,
            gtoComparison: {
                accuracy: comparisonResult.accuracy.overall,
                grade: comparisonResult.accuracy.grade,
                gtoFrequencies: comparisonResult.gtoSolution.frequencies,
                gtoEV: comparisonResult.gtoSolution.ev
            }
        };
    } catch (error) {
        console.error('GTO comparison failed:', error.message);
        return ourResult; // Return original result if comparison fails
    }
}

// ============================================================================
// Example 4: Caching Demonstration
// ============================================================================

async function example4_Caching() {
    console.log('\n=== Example 4: Caching Demonstration ===\n');

    const solver = new TexasSolverService();
    const handData = {
        heroHoleCards: ['As', 'Ks'],
        board: ['Qh', 'Jh', 'Th'],
        potSize: 100,
        betSize: 50,
        street: 'flop',
        position: 'BTN'
    };

    console.log('First call (will solve and cache)...');
    const start1 = Date.now();
    const solution1 = await solver.solveHand(handData);
    const time1 = Date.now() - start1;
    console.log(`Time: ${time1}ms`);

    console.log('\nSecond call (will use cache)...');
    const start2 = Date.now();
    const solution2 = await solver.solveHand(handData);
    const time2 = Date.now() - start2;
    console.log(`Time: ${time2}ms`);
    console.log(`Speedup: ${(time1 / time2).toFixed(2)}x faster`);
}

// ============================================================================
// Example 5: Error Handling
// ============================================================================

async function example5_ErrorHandling() {
    console.log('\n=== Example 5: Error Handling ===\n');

    const solver = new TexasSolverService({
        solverPath: './TexasSolver',
        timeout: 60000 // 1 minute timeout
    });
    const comparison = new GTOComparisonService(solver);

    const handData = {
        heroHoleCards: ['As', 'Ks'],
        board: ['Qh', 'Jh', 'Th'],
        potSize: 100,
        betSize: 50,
        street: 'flop',
        position: 'BTN'
    };

    const ourCalculation = {
        frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
        ev: { fold: 0, call: 10, raise: 15, total: 11.5 }
    };

    try {
        const result = await comparison.compareWithGTO(ourCalculation, handData);
        console.log('Comparison successful!');
        console.log(`Accuracy: ${result.accuracy.overall.toFixed(2)}%`);
    } catch (error) {
        if (error.message.includes('Timeout')) {
            console.error('Solver timed out - try increasing timeout or simplifying scenario');
        } else if (error.message.includes('Command not found')) {
            console.error('TexasSolver not found - check installation and path');
        } else if (error.message.includes('Invalid input')) {
            console.error('Invalid hand data format - check card format and structure');
        } else {
            console.error('Unknown error:', error.message);
        }
    }
}

// ============================================================================
// Run Examples
// ============================================================================

async function runExamples() {
    // Uncomment the example you want to run:
    
    // await example1_BasicComparison();
    // await example2_BatchValidation();
    // await example3_IntegrationWithPipeline();
    // await example4_Caching();
    // await example5_ErrorHandling();
}

// Export for use in other files
module.exports = {
    example1_BasicComparison,
    example2_BatchValidation,
    example3_IntegrationWithPipeline,
    example4_Caching,
    example5_ErrorHandling
};

// Run if executed directly
if (require.main === module) {
    runExamples().catch(console.error);
}

