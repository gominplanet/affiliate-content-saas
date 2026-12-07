<?php if (!defined('ABSPATH')) exit;
/* WORKSHOP: the homepage of a tools, garage and DIY title. The Editor's Pick
   large on the left with the latest headlines beside it as a log (category,
   date, read time in a typewriter face), three picks under them, then Pick of
   the Day, the banner strip, and each category as a list in two columns. The
   top section keeps .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P      = new MVP_Look_Posts();
$hero   = $P->hero();
$picks  = $P->picks(3);
$latest = $P->next(6);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-shop-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-shop-top">
        <div class="mvp-shop-lead">
          <?php mvp_look_story($hero, 'lead', ['dek' => 32, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'date', 'read']]); ?>
        </div>
        <?php if ($latest): ?>
        <aside class="mvp-shop-log">
          <h2 class="mvp-shop-log-title"><?php esc_html_e('Latest', 'mvp-affiliate'); ?></h2>
          <?php foreach ($latest as $pid) mvp_look_story($pid, 'text', ['h' => 'h4', 'meta' => ['date', 'read']]); ?>
        </aside>
        <?php endif; ?>
      </div>
      <?php if ($picks): ?>
      <div class="mvp-shop-picks">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'card', ['meta' => ['date', 'read']]); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $bins = [];
  foreach ($P->categories() as $cat) {
      if (count($bins) >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 3);
      if ($ids) $bins[] = [$cat, $ids];
  }
  // Pairs only: a list left alone on a row gives its posts back to "More".
  while (count($bins) > 2 && count($bins) % 2 !== 0) {
      [, $spare] = array_pop($bins);
      $P->unmark($spare);
  }
  if ($bins):
  ?>
  <section class="mvp-section mvp-shop-bins">
    <div class="mvp-container">
      <div class="mvp-shop-bin-grid">
        <?php foreach ($bins as [$cat, $ids]): ?>
        <div class="mvp-shop-bin">
          <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
          <?php foreach ($ids as $pid) mvp_look_story($pid, 'row', ['kicker' => false, 'h' => 'h4', 'meta' => ['date', 'read']]); ?>
        </div>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-shop-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-shop-bin-grid">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'row', ['h' => 'h4', 'meta' => ['date', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
