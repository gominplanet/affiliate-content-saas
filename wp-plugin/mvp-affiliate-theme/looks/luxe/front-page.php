<?php if (!defined('ABSPATH')) exit;
/* LUXE: the homepage of a luxury title. The Editor's Pick wide across the
   page (picture beside the headline), a run of four picks under it, then Pick
   of the Day, the banner strip, the latest in two columns, and each category
   as its own block (a large story and three beside it, every second block on
   black) with a link to the rest. The top section keeps .mvp-lead and
   .mvp-section-picks for the plugin. */
get_header();
$P    = new MVP_Look_Posts();
$hero = $P->hero();
$run  = $P->picks(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-luxe-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-luxe-lead">
        <?php mvp_look_story($hero, 'wide', ['dek' => 34, 'h' => 'h2', 'eager' => true, 'meta' => ['author']]); ?>
      </div>
      <?php if ($run): ?>
      <div class="mvp-luxe-run">
        <?php foreach ($run as $pid) mvp_look_story($pid, 'card', ['meta' => ['author']]); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php $latest = $P->next(8); if ($latest): ?>
  <section class="mvp-section mvp-luxe-latest">
    <div class="mvp-container">
      <?php mvp_look_head(__('Latest', 'mvp-affiliate')); ?>
      <div class="mvp-luxe-latest-list">
        <?php foreach ($latest as $pid) mvp_look_story($pid, 'row', ['meta' => ['author']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php
  $blocks = 0;
  foreach ($P->categories() as $cat):
      if ($blocks >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 3);
      if (!$ids) continue;
      $blocks++;
  ?>
  <section class="mvp-section mvp-luxe-block<?php echo $blocks % 2 === 0 ? ' mvp-luxe-block--dark' : ''; ?>">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-luxe-block-grid">
        <?php foreach ($ids as $i => $pid) mvp_look_story($pid, $i === 0 ? 'card' : 'row', ['kicker' => false, 'dek' => $i === 0 ? 24 : 0, 'meta' => ['author']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
