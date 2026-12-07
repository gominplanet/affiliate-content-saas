<?php if (!defined('ABSPATH')) exit;
/* LEDGER: the homepage, laid out like a business paper's front page. Three
   columns up top: the Editor's Pick large on the left, a picture story and
   three headlines in the middle, the latest headlines down the right beside a
   thin rule. Then Pick of the Day, the banner strip, a "desk" for each
   category (four across: one picture story and three headlines each), and
   more stories with the summary and a small picture. The top section keeps
   .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P    = new MVP_Look_Posts();
$hero = $P->hero();
$mid  = $P->picks(4);
$side = $P->next(5);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-ledger-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-ledger-top">
      <div class="mvp-ledger-lead">
        <?php mvp_look_story($hero, 'lead', ['dek' => 40, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'date']]); ?>
      </div>
      <div class="mvp-ledger-mid">
        <?php foreach ($mid as $i => $pid) mvp_look_story($pid, $i === 0 ? 'card' : 'text', ['meta' => ['author']]); ?>
      </div>
      <?php if ($side): ?>
      <aside class="mvp-ledger-side">
        <h2 class="mvp-ledger-side-title"><?php esc_html_e('Latest', 'mvp-affiliate'); ?></h2>
        <?php foreach ($side as $pid) mvp_look_story($pid, 'text', ['h' => 'h4', 'meta' => ['author']]); ?>
      </aside>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $desks = [];
  foreach ($P->categories() as $cat) {
      if (count($desks) >= 8) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 2);
      if ($ids) $desks[] = [$cat, $ids];
  }
  // Full rows of four only: a desk left alone on a row gives its posts back to "More stories".
  while (count($desks) > 4 && count($desks) % 4 !== 0) {
      [, $spare] = array_pop($desks);
      $P->unmark($spare);
  }
  if ($desks):
  ?>
  <section class="mvp-section mvp-ledger-desks">
    <div class="mvp-container">
      <div class="mvp-ledger-desk-grid">
        <?php foreach ($desks as [$cat, $ids]): ?>
        <div class="mvp-ledger-desk">
          <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
          <?php foreach ($ids as $i => $pid) mvp_look_story($pid, $i === 0 ? 'card' : 'text', ['kicker' => false, 'h' => 'h4', 'meta' => $i === 0 ? ['author'] : []]); ?>
        </div>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-ledger-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More stories', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-ledger-more-list">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'side', ['dek' => 28, 'meta' => ['author', 'date']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
