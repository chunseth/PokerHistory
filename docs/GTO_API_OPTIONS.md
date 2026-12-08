# GTO Solver API Options for EV Comparison

This document outlines available options for accessing real GTO-calculated data to compare against our EV calculations.

## Commercial Solutions (No Public API)

### 1. GTO Wizard
- **Website**: https://gtowizard.com
- **Status**: No public API mentioned
- **Action**: Contact support for developer/API access
- **Email**: Check their website for support contact

### 2. GTOBase
- **Website**: https://gtobase.com
- **Status**: No public API mentioned
- **Action**: Contact support for potential integration options
- **Features**: Comprehensive library of GTO solutions for various formats

### 3. Deepsolver
- **Website**: https://deepsolver.com
- **Status**: No public API mentioned
- **Action**: Contact support for API access
- **Features**: Cloud-based, fast solutions

### 4. PocketSolver
- **Website**: https://www.pocketsolver.com
- **Status**: No public API mentioned
- **Action**: Contact support for integration options

## Open-Source Solutions (Recommended)

### 1. TexasSolver ⭐ **BEST OPTION**
- **GitHub**: https://github.com/bupticybee/TexasSolver
- **Status**: Open-source, actively maintained
- **Key Feature**: Can dump strategies to JSON files
- **Integration**: Can be integrated directly or run as CLI tool
- **Language**: C++ with Python bindings
- **Advantages**:
  - Can export solutions to JSON
  - Command-line interface
  - Can be integrated into our codebase
  - Free and open-source

### 2. HeadsUpSolver
- **GitHub**: https://github.com/nier2kirito/HeadsUpSolver
- **Status**: Open-source
- **Features**: 
  - Counterfactual Regret Minimization (CFR)
  - Supports range input
  - Real-time decision-making
- **Limitation**: Heads-up only (2 players)

### 3. QuickGTO
- **GitHub**: https://github.com/sol5000/gto
- **Status**: Open-source
- **Features**:
  - Command-line interface
  - Streamlit GUI
  - Monte Carlo equity simulations
- **Language**: Python

## Recommended Approach

### Option 1: Integrate TexasSolver (Recommended)
1. Clone/build TexasSolver
2. Use it to solve specific scenarios
3. Export solutions to JSON
4. Create a comparison service that:
   - Takes hand data
   - Calls TexasSolver (or reads pre-computed solutions)
   - Compares results with our EV calculations

### Option 2: Contact Commercial Providers
1. Reach out to GTO Wizard, GTOBase, or Deepsolver
2. Inquire about:
   - Developer API access
   - Bulk data export
   - Licensing for comparison/validation purposes
3. May require paid subscription or licensing

### Option 3: Pre-computed Solution Database
1. Use TexasSolver to pre-compute common scenarios
2. Store solutions in a database
3. Query database for comparison
4. Cache frequently used scenarios

## Implementation Plan

### Phase 1: TexasSolver Integration
1. Set up TexasSolver locally (path: `./TexasSolver`)
2. Create wrapper service to:
   - Format hand data for TexasSolver
   - Execute solver
   - Parse JSON output
   - Compare with our EV calculations

### Phase 2: Comparison Service
1. Create comparison module that:
   - Takes our EV calculation results
   - Fetches GTO solution from TexasSolver
   - Calculates differences
   - Generates comparison reports

### Phase 3: Validation Suite
1. Create test suite with known scenarios
2. Compare our calculations vs GTO solutions
3. Identify areas of improvement
4. Track accuracy metrics

## Example Integration Structure

```
src/services/gtoComparison/
├── texasSolverService.js    # Interface with TexasSolver
├── comparisonService.js      # Compare our EV vs GTO
├── validationSuite.js        # Test suite
└── gtoDataCache.js          # Cache pre-computed solutions
```

## Next Steps

1. **Immediate**: Set up TexasSolver and test basic integration
2. **Short-term**: Create comparison service
3. **Long-term**: Build validation suite and accuracy tracking

## Resources

- TexasSolver GitHub: https://github.com/bupticybee/TexasSolver
- HeadsUpSolver GitHub: https://github.com/nier2kirito/HeadsUpSolver
- QuickGTO GitHub: https://github.com/sol5000/gto

