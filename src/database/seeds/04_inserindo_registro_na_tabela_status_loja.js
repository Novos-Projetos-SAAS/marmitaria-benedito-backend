import { assertInitialSeedExecution } from '../seedGuard.js';

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> } 
 */
export async function seed(knex) {
    assertInitialSeedExecution(knex);

    // Apagando registros existentes
    await knex('status_loja').del();

    // INserindo registro
    await knex('status_loja').insert([
        { id: 1, esta_aberta: true }
    ]);
};
