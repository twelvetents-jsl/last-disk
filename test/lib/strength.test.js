import { test } from 'node:test';
import assert from 'node:assert';
import { estimateEntropy, strengthEmoji, strengthColor } from '../../src/lib/strength.js';

test('strength', async (t) => {
  await t.test('estimateEntropy on empty passphrase', () => {
    const result = estimateEntropy('');

    assert.strictEqual(result.bits, 0);
    assert.strictEqual(result.score, 0);
    assert.match(result.feedback, /empty/i);
  });

  await t.test('estimateEntropy on weak passphrase', () => {
    const result = estimateEntropy('123');

    assert.ok(result.bits > 0 && result.bits < 30);
    assert.strictEqual(result.score, 0);
  });

  await t.test('estimateEntropy on medium passphrase', () => {
    const result = estimateEntropy('Password123');

    assert.ok(result.bits > 30 && result.bits < 70);
    assert.ok(result.score >= 1 && result.score <= 2);
  });

  await t.test('estimateEntropy on strong passphrase', () => {
    const result = estimateEntropy('MySecure#Pass123!');

    assert.ok(result.bits > 70);
    assert.ok(result.score >= 2);
  });

  await t.test('estimateEntropy recognizes random words', () => {
    const result = estimateEntropy('correct horse battery staple');

    // Should boost entropy estimate for random words
    assert.ok(result.bits >= 40, 'Should recognize random words');
    assert.match(result.feedback, /words/i);
  });

  await t.test('estimateEntropy does not block 12+ characters', () => {
    // Even a simple passphrase with 12+ chars should not be blocked
    const result = estimateEntropy('123456789012');

    assert.ok(true, 'Should not throw or reject');
    assert.ok(result.bits > 0);
  });

  await t.test('estimateEntropy includes character class feedback', () => {
    const result = estimateEntropy('abc');

    assert.match(result.feedback, /uppercase|numbers|special/i);
  });

  await t.test('strengthEmoji returns valid emoji', () => {
    for (let score = 0; score <= 4; score++) {
      const emoji = strengthEmoji(score);
      assert.ok(emoji.length > 0, `Score ${score} should have emoji`);
    }
  });

  await t.test('strengthColor returns valid class', () => {
    for (let score = 0; score <= 4; score++) {
      const color = strengthColor(score);
      assert.ok(color.length > 0, `Score ${score} should have color`);
      assert.match(color, /^[a-z-]+$/, 'Should be valid CSS class name');
    }
  });

  await t.test('strengthEmoji bounds checking', () => {
    // Out of range scores should still return something
    assert.ok(strengthEmoji(-1).length > 0);
    assert.ok(strengthEmoji(99).length > 0);
  });

  await t.test('entropy scores increase with length', () => {
    const short = estimateEntropy('Pass');
    const long = estimateEntropy('PassPhrase');

    assert.ok(long.bits > short.bits, 'Longer should have more entropy');
  });

  await t.test('entropy scores increase with character classes', () => {
    const lowercase = estimateEntropy('abcdefghij');
    const mixed = estimateEntropy('aBcDeFgHiJ');
    const numbers = estimateEntropy('aBcDeFgH1J');
    const special = estimateEntropy('aBcDeFgH1@');

    assert.ok(mixed.bits > lowercase.bits);
    assert.ok(numbers.bits > mixed.bits);
    assert.ok(special.bits > numbers.bits);
  });

  await t.test('random words boost is applied', () => {
    const fourWords = estimateEntropy('apple banana cherry date');
    const fourChars = estimateEntropy('abcd');

    assert.ok(fourWords.bits > fourChars.bits);
  });

  await t.test('random words with hyphens', () => {
    const result = estimateEntropy('apple-banana-cherry-date');

    assert.ok(result.feedback.includes('words') || result.bits >= 40);
  });
});

test('strength nudges toward four or more random words first', () => {
  const short = estimateEntropy('Summer2024!');
  assert.match(short.feedback, /^Try four or more random words/);
  const words = estimateEntropy('lantern quiet maple orbit');
  assert.doesNotMatch(words.feedback, /uppercase|numbers|symbols/);
});
