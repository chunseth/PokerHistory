# TexasSolver Service Usage Guide

This guide explains how to use the TexasSolver service to compare your EV calculations with real GTO solutions.

## Overview

TexasSolver is an open-source GTO solver that uses Counterfactual Regret Minimization (CFR) to compute optimal poker strategies. Our service wraps TexasSolver to:
- Format hand data for the solver
- Execute the solver
- Parse and cache results
- Compare with our EV calculations

## Prerequisites

### 1. Install TexasSolver

**Download:**
- Visit: https://github.com/bupticybee/TexasSolver/releases
- Download the appropriate package for your OS (Windows, macOS, or Linux)
- Extract to `./TexasSolver` directory in your project root

**Verify Installation:**
```bash
cd ./TexasSolver
# Check if executable exists
ls -la TexasSolver  # Linux/macOS
# or
dir TexasSolver.exe  # Windows
```

### 2. Understand TexasSolver CLI

TexasSolver console version uses a config file format:
```bash
./TexasSolver -config config.json
```

The config file defines:
- Game tree structure
- Bet sizings
- Player ranges
- Board cards
- Stack sizes

## Service Architecture

```
Your Hand Data → TexasSolverService → TexasSolver CLI → JSON Output → Parsed Solution
```

## Basic Usage

### Step 1: Import the Service

```javascript
const TexasSolverService = require('./src/services/gtoComparison/texasSolverService');
const GTOComparisonService = require('./src/services/gtoComparison/comparisonService');
```

### Step 2: Initialize the Service

```javascript
// Default configuration (uses ./TexasSolver)
const solver = new TexasSolverService();

// Or with custom configuration
const solver = new TexasSolverService({
    solverPath: './TexasSolver',        // Path to TexasSolver executable
    outputDir: './data/gto_solutions',  // Where to store temp files
    timeout: 300000                      // 5 minutes timeout
});
```

### Step 3: Prepare Your Hand Data

Format your hand data in the expected structure:

```javascript
const handData = {
    heroHoleCards: ['As', 'Ks'],        // Hero's cards
    board: ['Qh', 'Jh', 'Th'],          // Board cards
    potSize: 100,                        // Current pot size
    betSize: 50,                         // Current bet size
    street: 'flop',                      // 'flop', 'turn', or 'river'
    position: 'BTN',                     // Position
    stackSizes: {                        // Optional: stack sizes
        hero: 1000,
        villain: 1000
    }
};
```

### Step 4: Solve the Hand

```javascript
try {
    const gtoSolution = await solver.solveHand(handData);
    console.log('GTO Solution:', gtoSolution);
} catch (error) {
    console.error('Error solving hand:', error);
}
```

### Step 5: Compare with Your Calculation

```javascript
const comparison = new GTOComparisonService(solver);

// Your EV calculation result
const ourCalculation = {
    frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
    ev: { fold: 0, call: 10, raise: 15, total: 12.5 }
};

// Compare
const result = await comparison.compareWithGTO(ourCalculation, handData);
console.log(comparison.generateReport(result));
```

## Complete Example

```javascript
const TexasSolverService = require('./src/services/gtoComparison/texasSolverService');
const GTOComparisonService = require('./src/services/gtoComparison/comparisonService');

async function compareHand() {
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

    // Your calculation (from your EV pipeline)
    const ourCalculation = {
        frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
        ev: { fold: 0, call: 10, raise: 15, total: 12.5 }
    };

    // Compare
    const result = await comparison.compareWithGTO(ourCalculation, handData);
    
    // Print report
    console.log(comparison.generateReport(result));
    
    // Access detailed results
    console.log('Accuracy:', result.accuracy.overall, '%');
    console.log('Grade:', result.accuracy.grade);
}

compareHand().catch(console.error);
```

## Understanding the Output

### GTO Solution Structure

```javascript
{
    frequencies: {
        fold: 0.5,    // Fold frequency (0-1)
        call: 0.4,    // Call frequency (0-1)
        raise: 0.1    // Raise frequency (0-1)
    },
    ev: {
        fold: 0,      // EV of folding
        call: 10,     // EV of calling
        raise: 15,    // EV of raising
        total: 12.5   // Total EV
    },
    strategy: { /* detailed strategy breakdown */ },
    metadata: {
        solver: 'TexasSolver',
        timestamp: '2024-01-01T00:00:00.000Z',
        raw: { /* raw solver output */ }
    }
}
```

### Comparison Result Structure

```javascript
{
    ourCalculation: { /* your calculation */ },
    gtoSolution: { /* GTO solution */ },
    frequencyComparison: {
        differences: {
            fold: { our: 0.5, gto: 0.5, delta: 0, percentDiff: 0 },
            call: { our: 0.4, gto: 0.4, delta: 0, percentDiff: 0 },
            raise: { our: 0.1, gto: 0.1, delta: 0, percentDiff: 0 }
        },
        totalDelta: 0.05  // Average difference
    },
    evComparison: {
        differences: { /* similar structure */ },
        totalEV: { our: 12.5, gto: 12.5, delta: 0, percentDiff: 0 }
    },
    accuracy: {
        frequency: 95.0,   // Frequency accuracy %
        ev: 98.5,          // EV accuracy %
        overall: 97.0,     // Overall accuracy %
        grade: 'A+'        // Letter grade
    }
}
```

## Caching

The service automatically caches solutions to avoid re-solving identical scenarios:

```javascript
// First call - solves and caches
const solution1 = await solver.solveHand(handData);

// Second call - loads from cache (much faster)
const solution2 = await solver.solveHand(handData);
```

Cache files are stored in: `./data/gto_solutions/cache/`

## Integration with Your EV Pipeline

### Option 1: Direct Integration

```javascript
// In your EV calculation pipeline
const { calculateEV } = require('./yourEvCalculation');
const TexasSolverService = require('./src/services/gtoComparison/texasSolverService');
const GTOComparisonService = require('./src/services/gtoComparison/comparisonService');

async function calculateAndCompare(hand) {
    // Your calculation
    const ourResult = calculateEV(hand);
    
    // Compare with GTO (optional, can be async/background)
    const solver = new TexasSolverService();
    const comparison = new GTOComparisonService(solver);
    const comparisonResult = await comparison.compareWithGTO(ourResult, hand);
    
    return {
        ...ourResult,
        gtoComparison: comparisonResult
    };
}
```

### Option 2: Batch Validation

```javascript
async function validateEVCalculations(hands) {
    const solver = new TexasSolverService();
    const comparison = new GTOComparisonService(solver);
    const results = [];

    for (const hand of hands) {
        const ourCalc = calculateEV(hand);
        const comp = await comparison.compareWithGTO(ourCalc, hand);
        results.push({
            hand,
            accuracy: comp.accuracy.overall,
            grade: comp.accuracy.grade
        });
    }

    // Analyze results
    const avgAccuracy = results.reduce((sum, r) => sum + r.accuracy, 0) / results.length;
    console.log(`Average accuracy: ${avgAccuracy.toFixed(2)}%`);
    
    return results;
}
```

## Troubleshooting

### Issue: "Failed to solve hand: Command not found"

**Solution:** Verify TexasSolver is installed and path is correct:
```javascript
const solver = new TexasSolverService({
    solverPath: './TexasSolver'  // Or full path: '/full/path/to/TexasSolver'
});
```

### Issue: "Timeout exceeded"

**Solution:** Increase timeout for complex scenarios:
```javascript
const solver = new TexasSolverService({
    timeout: 600000  // 10 minutes
});
```

### Issue: "Invalid input format"

**Solution:** Check your hand data format:
- Cards must be in format: `'As'`, `'Kh'`, `'Qd'`, `'Jc'`
- Board must be array of 3-5 cards
- Street must be: `'flop'`, `'turn'`, or `'river'`

### Issue: TexasSolver config format

**Note:** The service currently assumes a simplified interface. If TexasSolver requires a specific config format, you may need to:

1. Check TexasSolver's actual CLI format
2. Update `formatHandForSolver()` to match their config structure
3. Update `solveHand()` to use the correct command format

## Performance Considerations

1. **Caching**: Always use caching for repeated scenarios
2. **Pre-compute**: For common scenarios, pre-compute and store in database
3. **Async Processing**: Run comparisons in background/async to not block main flow
4. **Timeout**: Adjust timeout based on scenario complexity

## Next Steps

1. Test with simple scenarios first
2. Verify TexasSolver output format matches expectations
3. Adjust parsing logic if needed (`parseSolution()` method)
4. Build validation suite with known scenarios
5. Track accuracy metrics over time

## Resources

- TexasSolver GitHub: https://github.com/bupticybee/TexasSolver
- TexasSolver Documentation: https://bupticybee.github.io/texassolver_page/
- Service Code: `src/services/gtoComparison/`

