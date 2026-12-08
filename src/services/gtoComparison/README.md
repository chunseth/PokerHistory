# GTO Comparison Service

This service compares our EV calculations with real GTO solver results to validate accuracy.

## Setup

### 1. Install TexasSolver

```bash
# Clone TexasSolver
git clone https://github.com/bupticybee/TexasSolver.git
cd TexasSolver

# Follow installation instructions in their README
# Typically involves:
# - Installing dependencies
# - Building the solver
# - Setting up Python bindings (if needed)
```

### 2. Configure Service

The default solver path is `./TexasSolver`. If your TexasSolver is in a different location, update it:

```javascript
const texasSolver = new TexasSolverService({
    solverPath: './TexasSolver', // Default path
    outputDir: './data/gto_solutions',
    timeout: 300000 // 5 minutes
});
```

If TexasSolver is in a different location, specify the full path:

```javascript
const texasSolver = new TexasSolverService({
    solverPath: '/path/to/TexasSolver',
    outputDir: './data/gto_solutions',
    timeout: 300000
});
```

## Usage

### Basic Comparison

```javascript
const TexasSolverService = require('./texasSolverService');
const GTOComparisonService = require('./comparisonService');

const solver = new TexasSolverService();
const comparison = new GTOComparisonService(solver);

// Your EV calculation result
const ourCalculation = {
    frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
    ev: { fold: 0, call: 10, raise: 15, total: 12.5 }
};

// Hand data
const handData = {
    heroHoleCards: ['As', 'Ks'],
    board: ['Qh', 'Jh', 'Th'],
    potSize: 100,
    betSize: 50,
    street: 'flop',
    position: 'BTN'
};

// Compare
const result = await comparison.compareWithGTO(ourCalculation, handData);
console.log(comparison.generateReport(result));
```

### Batch Comparison

```javascript
const hands = [/* array of hand data */];
const results = [];

for (const hand of hands) {
    const ourCalc = calculateEV(hand); // Your calculation
    const comparison = await comparisonService.compareWithGTO(ourCalc, hand);
    results.push(comparison);
}

// Analyze results
const avgAccuracy = results.reduce((sum, r) => sum + r.accuracy.overall, 0) / results.length;
console.log(`Average accuracy: ${avgAccuracy.toFixed(2)}%`);
```

## Output Format

```javascript
{
    ourCalculation: { /* your calculation */ },
    gtoSolution: {
        frequencies: { fold: 0.5, call: 0.4, raise: 0.1 },
        ev: { fold: 0, call: 10, raise: 15, total: 12.5 },
        strategy: { /* detailed strategy */ }
    },
    frequencyComparison: {
        differences: {
            fold: { our: 0.5, gto: 0.5, delta: 0, percentDiff: 0 },
            // ...
        },
        totalDelta: 0.05
    },
    evComparison: {
        differences: { /* similar structure */ },
        totalEV: { our: 12.5, gto: 12.5, delta: 0, percentDiff: 0 }
    },
    accuracy: {
        frequency: 95.0,
        ev: 98.5,
        overall: 97.0,
        grade: 'A+'
    }
}
```

## Caching

Solutions are automatically cached to avoid re-solving identical scenarios. Cache files are stored in `./data/gto_solutions/cache/`.

## Notes

- TexasSolver may take time to solve complex scenarios
- Consider pre-computing common scenarios
- Adjust timeout based on scenario complexity
- Monitor solver output directory size

## Alternative: Pre-computed Solutions

If TexasSolver is too slow for real-time use, consider:

1. Pre-compute common scenarios
2. Store in database
3. Query database for comparison
4. Only solve new scenarios on-demand

