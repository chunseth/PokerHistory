/**
 * TexasSolver Service
 * Interface for interacting with TexasSolver (open-source GTO solver)
 * 
 * TexasSolver: https://github.com/bupticybee/TexasSolver
 * Can dump strategies to JSON files for comparison
 */

const { exec } = require('child_process');
const fs = require('fs').promises;
const path = require('path');
const util = require('util');

const execPromise = util.promisify(exec);

class TexasSolverService {
    constructor(options = {}) {
        this.solverPath = options.solverPath || './TexasSolver';
        this.outputDir = options.outputDir || './data/gto_solutions';
        this.timeout = options.timeout || 300000; // 5 minutes default
    }

    /**
     * Format hand data for TexasSolver input
     * @param {Object} handData - Hand data in our format
     * @returns {Object} TexasSolver input format
     */
    formatHandForSolver(handData) {
        const {
            heroHoleCards = [],
            board = [],
            potSize = 0,
            betSize = 0,
            street = 'flop',
            position = 'BTN',
            stackSizes = {}
        } = handData;

        // Convert cards to TexasSolver format
        const formatCard = (card) => {
            // Convert from 'As' format to TexasSolver format
            const rank = card[0];
            const suit = card[1];
            const suitMap = { 's': 'spades', 'h': 'hearts', 'd': 'diamonds', 'c': 'clubs' };
            return `${rank}${suitMap[suit] || suit}`;
        };

        return {
            heroCards: heroHoleCards.map(formatCard),
            board: board.map(formatCard),
            pot: potSize,
            bet: betSize,
            street: street,
            position: position,
            stacks: stackSizes
        };
    }

    /**
     * Execute TexasSolver and get GTO solution
     * @param {Object} handData - Hand data
     * @returns {Promise<Object>} GTO solution with frequencies and EV
     */
    async solveHand(handData) {
        try {
            // Check cache first
            const scenarioKey = this.generateScenarioKey(handData);
            const cached = await this.loadCachedSolution(scenarioKey);
            if (cached) {
                console.log('Using cached solution for scenario:', scenarioKey);
                return cached;
            }

            // Format input - create TexasSolver config file
            const config = this.createTexasSolverConfig(handData);
            
            // Create config file
            const configFile = path.join(this.outputDir, `config_${Date.now()}.json`);
            await fs.mkdir(this.outputDir, { recursive: true });
            await fs.writeFile(configFile, JSON.stringify(config, null, 2));

            // Execute TexasSolver
            // TexasSolver uses: ./TexasSolver -config config.json
            // Output is typically written to a file or stdout
            const outputFile = path.join(this.outputDir, `output_${Date.now()}.json`);
            
            // Try different command formats based on TexasSolver version
            let command;
            if (process.platform === 'win32') {
                command = `"${this.solverPath}" -config "${configFile}" -output "${outputFile}"`;
            } else {
                command = `${this.solverPath} -config "${configFile}" -output "${outputFile}"`;
            }

            console.log('Executing TexasSolver:', command);
            const { stdout, stderr } = await execPromise(command, {
                timeout: this.timeout,
                maxBuffer: 10 * 1024 * 1024, // 10MB buffer
                cwd: path.dirname(this.solverPath) // Run from solver directory
            });

            // Read output file (or parse stdout if no output file)
            let solution;
            try {
                const output = await fs.readFile(outputFile, 'utf8');
                solution = JSON.parse(output);
            } catch (e) {
                // If no output file, try parsing stdout
                if (stdout) {
                    solution = JSON.parse(stdout);
                } else {
                    throw new Error('No output from TexasSolver');
                }
            }

            // Parse and cache solution
            const parsedSolution = this.parseSolution(solution);
            await this.cacheSolution(scenarioKey, parsedSolution);

            // Cleanup temp files
            await fs.unlink(configFile).catch(() => {});
            await fs.unlink(outputFile).catch(() => {});

            return parsedSolution;
        } catch (error) {
            console.error('TexasSolver error:', error);
            console.error('Error details:', error.stderr || error.message);
            throw new Error(`Failed to solve hand: ${error.message}`);
        }
    }

    /**
     * Create TexasSolver config file format
     * Note: This is a template - adjust based on actual TexasSolver config format
     * @param {Object} handData - Hand data
     * @returns {Object} TexasSolver config structure
     */
    createTexasSolverConfig(handData) {
        const {
            heroHoleCards = [],
            board = [],
            potSize = 0,
            betSize = 0,
            street = 'flop',
            position = 'BTN',
            stackSizes = {}
        } = handData;

        // Convert cards to TexasSolver format
        // TexasSolver typically uses format like: "As", "Kh", etc.
        const formatCard = (card) => {
            // Keep our format (As, Kh, etc.) - TexasSolver should accept this
            return card;
        };

        // Create config structure
        // NOTE: This is a template - you'll need to adjust based on actual TexasSolver config format
        // Check TexasSolver documentation for exact config structure
        return {
            game: {
                type: 'texas_holdem',
                street: street,
                pot: potSize,
                bet: betSize,
                stacks: stackSizes
            },
            players: {
                hero: {
                    cards: heroHoleCards.map(formatCard),
                    position: position
                },
                villain: {
                    // Villain range will be determined by solver
                }
            },
            board: board.map(formatCard),
            settings: {
                iterations: 1000000,  // Adjust based on desired accuracy
                threads: 4            // Adjust based on CPU
            }
        };
    }

    /**
     * Parse TexasSolver output into our format
     * @param {Object} solverOutput - Raw TexasSolver output
     * @returns {Object} Parsed solution
     */
    parseSolution(solverOutput) {
        // Parse TexasSolver JSON output
        // Format may vary - adjust based on actual TexasSolver output
        return {
            frequencies: {
                fold: solverOutput.fold_frequency || 0,
                call: solverOutput.call_frequency || 0,
                raise: solverOutput.raise_frequency || 0
            },
            ev: {
                fold: solverOutput.ev_fold || 0,
                call: solverOutput.ev_call || 0,
                raise: solverOutput.ev_raise || 0,
                total: solverOutput.ev_total || 0
            },
            strategy: solverOutput.strategy || {},
            metadata: {
                solver: 'TexasSolver',
                timestamp: new Date().toISOString(),
                raw: solverOutput
            }
        };
    }

    /**
     * Load pre-computed solution from cache
     * @param {string} scenarioKey - Unique key for the scenario
     * @returns {Promise<Object|null>} Cached solution or null
     */
    async loadCachedSolution(scenarioKey) {
        try {
            const cacheFile = path.join(this.outputDir, 'cache', `${scenarioKey}.json`);
            const data = await fs.readFile(cacheFile, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            return null;
        }
    }

    /**
     * Cache a solution for future use
     * @param {string} scenarioKey - Unique key for the scenario
     * @param {Object} solution - Solution to cache
     */
    async cacheSolution(scenarioKey, solution) {
        try {
            const cacheDir = path.join(this.outputDir, 'cache');
            await fs.mkdir(cacheDir, { recursive: true });
            const cacheFile = path.join(cacheDir, `${scenarioKey}.json`);
            await fs.writeFile(cacheFile, JSON.stringify(solution, null, 2));
        } catch (error) {
            console.error('Failed to cache solution:', error);
        }
    }

    /**
     * Generate scenario key for caching
     * @param {Object} handData - Hand data
     * @returns {string} Unique scenario key
     */
    generateScenarioKey(handData) {
        const {
            heroHoleCards = [],
            board = [],
            potSize = 0,
            betSize = 0,
            street = 'flop'
        } = handData;

        // Create deterministic key
        const cards = [...heroHoleCards, ...board].sort().join(',');
        const key = `${street}_${cards}_pot${potSize}_bet${betSize}`;
        return Buffer.from(key).toString('base64').replace(/[^a-zA-Z0-9]/g, '');
    }
}

module.exports = TexasSolverService;

